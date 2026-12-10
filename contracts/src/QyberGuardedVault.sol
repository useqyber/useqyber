// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {QyberRegistry} from "./QyberRegistry.sol";

/// @title QyberGuardedVault
/// @notice ETH vaults that pay out only with two keys: the owner's wallet (ECDSA, it sends the transaction) AND a valid
///         LMS signature from the vault's registered tree, verified in QyberRegistry. The first consumer contract of
///         QyberRegistry.
///
///         Powers, exactly:
///         - Anyone may deposit ETH into any vault.
///         - release / rotateTree: owner wallet + LMS signature over that exact action (vault, recipient, amount, nonce).
///         - startExit: the owner wallet alone. It starts a public 30-day countdown; after it, finishExit sends the whole
///           balance to the OWNER address only (never to another address). Any valid LMS signature over
///           "cancel exit" for the current nonce cancels the countdown, sent by anyone.
///         - Nobody else can move a vault's ETH. No admin, no fee, no pause, no upgrade.
///
///         So a stolen wallet key alone can only start a 30-day public exit that the LMS key can cancel; a stolen LMS
///         key alone can do nothing without the wallet. Losing BOTH the LMS key and its state leaves only the exit path.
///
///         The last free index of a tree is kept back: a release or exit cancel is refused when it would use the final
///         free index, so the owner can always sign a rotation to a fresh tree.
contract QyberGuardedVault {
    uint256 public constant EXIT_DELAY = 30 days;
    bytes32 public constant RELEASE_TAG = keccak256("useQyber.vault.release.v1");
    bytes32 public constant ROTATE_TAG = keccak256("useQyber.vault.rotate.v1");
    bytes32 public constant CANCEL_EXIT_TAG = keccak256("useQyber.vault.cancelExit.v1");

    QyberRegistry public immutable registry;

    struct Vault {
        address owner;
        uint64 treeId;
        uint32 nonce; //       increases on every accepted LMS action, so each signature fits one action only
        uint64 exitReadyAt; // 0 = no exit pending
        uint128 balance;
    }

    uint256 public vaultCount;
    uint256 public totalHeld;
    mapping(uint256 => Vault) private _vaults;

    uint256 private _lock = 1;

    event VaultCreated(uint256 indexed vaultId, address indexed owner, uint256 indexed treeId);
    event Deposited(uint256 indexed vaultId, address indexed from, uint256 amount);
    event Released(uint256 indexed vaultId, address indexed to, uint256 amount, uint32 q, uint32 nonce);
    event Refused(uint256 indexed vaultId, uint8 action, QyberRegistry.Status status, uint32 q);
    event TreeRotated(uint256 indexed vaultId, uint256 indexed oldTreeId, uint256 indexed newTreeId, uint32 q);
    event ExitStarted(uint256 indexed vaultId, uint64 readyAt);
    event ExitCancelled(uint256 indexed vaultId, uint32 q);
    event ExitFinished(uint256 indexed vaultId, address indexed owner, uint256 amount);

    error NotOwner();
    error UnknownVault();
    error NotTreeOwner();
    error ZeroAmount();
    error BadRecipient();
    error InsufficientBalance();
    error LastIndexReserved();
    error SignatureRefused(QyberRegistry.Status status);
    error ExitPending();
    error NoExitPending();
    error ExitNotReady(uint64 readyAt);
    error TransferFailed();
    error Reentrancy();

    uint8 private constant ACTION_RELEASE = 1;
    uint8 private constant ACTION_ROTATE = 2;
    uint8 private constant ACTION_CANCEL_EXIT = 3;

    constructor(QyberRegistry registry_) {
        registry = registry_;
    }

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    modifier onlyOwner(uint256 vaultId) {
        address o = _vaults[vaultId].owner;
        if (o == address(0)) revert UnknownVault();
        if (o != msg.sender) revert NotOwner();
        _;
    }

    // ------------------------------------------------------------------ create and fund

    /// @notice Opens a vault guarded by `treeId`, which must be registered by the caller.
    function createVault(uint256 treeId) external returns (uint256 vaultId) {
        if (registry.ownerOf(treeId) != msg.sender) revert NotTreeOwner();
        vaultId = ++vaultCount;
        _vaults[vaultId] = Vault({owner: msg.sender, treeId: uint64(treeId), nonce: 0, exitReadyAt: 0, balance: 0});
        emit VaultCreated(vaultId, msg.sender, treeId);
    }

    function deposit(uint256 vaultId) external payable {
        if (_vaults[vaultId].owner == address(0)) revert UnknownVault();
        if (msg.value == 0) revert ZeroAmount();
        _vaults[vaultId].balance += uint128(msg.value);
        totalHeld += msg.value;
        emit Deposited(vaultId, msg.sender, msg.value);
    }

    // ------------------------------------------------------------------ two-key actions

    /// @notice Pays `amount` wei to `to`. Needs the owner's wallet and an LMS signature over releasePayload(...).
    /// @return released false when the registry refused the signature as a reuse attempt (kept as an event; no funds move).
    function release(uint256 vaultId, address payable to, uint256 amount, bytes calldata sig)
        external
        nonReentrant
        onlyOwner(vaultId)
        returns (bool released)
    {
        Vault storage v = _vaults[vaultId];
        if (to == address(0)) revert BadRecipient();
        if (amount == 0) revert ZeroAmount();
        if (amount > v.balance) revert InsufficientBalance();
        if (registry.usedCount(v.treeId) >= registry.LEAVES() - 1) revert LastIndexReserved();

        bytes32 ph = keccak256(releasePayload(vaultId, to, amount, v.nonce));
        (QyberRegistry.Status st, uint32 q) = registry.verifyAndConsume(v.treeId, ph, sig);
        if (!_accepted(vaultId, ACTION_RELEASE, st, q)) return false;

        uint32 n = v.nonce;
        v.nonce = n + 1;
        v.balance -= uint128(amount);
        totalHeld -= amount;
        emit Released(vaultId, to, amount, q, n);
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
        return true;
    }

    /// @notice Moves the vault to a fresh tree (also owned by the caller). Allowed on the last free index.
    function rotateTree(uint256 vaultId, uint256 newTreeId, bytes calldata sig)
        external
        nonReentrant
        onlyOwner(vaultId)
        returns (bool rotated)
    {
        Vault storage v = _vaults[vaultId];
        if (registry.ownerOf(newTreeId) != msg.sender) revert NotTreeOwner();
        uint256 old = v.treeId;
        bytes32 ph = keccak256(rotatePayload(vaultId, newTreeId, v.nonce));
        (QyberRegistry.Status st, uint32 q) = registry.verifyAndConsume(old, ph, sig);
        if (!_accepted(vaultId, ACTION_ROTATE, st, q)) return false;
        v.nonce += 1;
        v.treeId = uint64(newTreeId);
        emit TreeRotated(vaultId, old, newTreeId, q);
        return true;
    }

    // ------------------------------------------------------------------ 30-day exit

    /// @notice Owner wallet only. Starts the public 30-day countdown to finishExit.
    function startExit(uint256 vaultId) external onlyOwner(vaultId) {
        Vault storage v = _vaults[vaultId];
        if (v.exitReadyAt != 0) revert ExitPending();
        uint64 readyAt = uint64(block.timestamp + EXIT_DELAY);
        v.exitReadyAt = readyAt;
        emit ExitStarted(vaultId, readyAt);
    }

    /// @notice Cancels a pending exit with an LMS signature over cancelExitPayload(vaultId, nonce). Anyone may send it:
    ///         the signature is what counts.
    function cancelExit(uint256 vaultId, bytes calldata sig) external nonReentrant returns (bool cancelled) {
        Vault storage v = _vaults[vaultId];
        if (v.owner == address(0)) revert UnknownVault();
        if (v.exitReadyAt == 0) revert NoExitPending();
        if (registry.usedCount(v.treeId) >= registry.LEAVES() - 1) revert LastIndexReserved();
        bytes32 ph = keccak256(cancelExitPayload(vaultId, v.nonce));
        (QyberRegistry.Status st, uint32 q) = registry.verifyAndConsume(v.treeId, ph, sig);
        if (!_accepted(vaultId, ACTION_CANCEL_EXIT, st, q)) return false;
        v.nonce += 1;
        v.exitReadyAt = 0;
        emit ExitCancelled(vaultId, q);
        return true;
    }

    /// @notice After the countdown, sends the whole balance to the owner address (no other recipient is possible).
    function finishExit(uint256 vaultId) external nonReentrant onlyOwner(vaultId) {
        Vault storage v = _vaults[vaultId];
        if (v.exitReadyAt == 0) revert NoExitPending();
        if (block.timestamp < v.exitReadyAt) revert ExitNotReady(v.exitReadyAt);
        uint256 amount = v.balance;
        v.balance = 0;
        v.exitReadyAt = 0;
        totalHeld -= amount;
        emit ExitFinished(vaultId, v.owner, amount);
        (bool ok,) = payable(v.owner).call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    /// @dev Ok -> continue. ReuseAttempt -> keep the registry's event, emit Refused, move nothing, return false (no
    ///      revert, or the evidence would vanish). Anything else -> revert.
    function _accepted(uint256 vaultId, uint8 action, QyberRegistry.Status st, uint32 q) private returns (bool) {
        if (st == QyberRegistry.Status.Ok) return true;
        if (st == QyberRegistry.Status.ReuseAttempt) {
            emit Refused(vaultId, action, st, q);
            return false;
        }
        revert SignatureRefused(st);
    }

    // ------------------------------------------------------------------ payloads (what the LMS key signs, hashed)

    function releasePayload(uint256 vaultId, address to, uint256 amount, uint32 nonce) public view returns (bytes memory) {
        return abi.encode(RELEASE_TAG, block.chainid, address(this), vaultId, to, amount, nonce);
    }

    function rotatePayload(uint256 vaultId, uint256 newTreeId, uint32 nonce) public view returns (bytes memory) {
        return abi.encode(ROTATE_TAG, block.chainid, address(this), vaultId, newTreeId, nonce);
    }

    function cancelExitPayload(uint256 vaultId, uint32 nonce) public view returns (bytes memory) {
        return abi.encode(CANCEL_EXIT_TAG, block.chainid, address(this), vaultId, nonce);
    }

    // ------------------------------------------------------------------ reads

    function vault(uint256 vaultId) external view returns (Vault memory) {
        return _vaults[vaultId];
    }
}
