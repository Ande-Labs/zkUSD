import { describe, expect, it, vi, beforeEach } from 'vitest';

// Types
type VaultStatus =
  | 'idle'
  | 'selecting'
  | 'ready'
  | 'building'
  | 'proving'
  | 'signing'
  | 'broadcasting'
  | 'success'
  | 'error'
  | 'waiting';

type VaultErrorType =
  | 'utxo_burned'
  | 'insufficient_funds'
  | 'need_split'
  | 'no_utxos'
  | 'all_reserved'
  | 'user_rejected'
  | 'broadcast_failed'
  | 'network_error'
  | 'validation_error'
  | null;

interface VaultState {
  status: VaultStatus;
  error: VaultErrorType;
  errorMessage: string | null;
  progress: number;
  statusMessage: string;
  retryAfter: number | null;
}

// State machine implementation for testing
class VaultStateMachine {
  private state: VaultState;

  constructor() {
    this.state = {
      status: 'idle',
      error: null,
      errorMessage: null,
      progress: 0,
      statusMessage: '',
      retryAfter: null,
    };
  }

  getState(): VaultState {
    return { ...this.state };
  }

  transition(action: string, payload?: Record<string, unknown>): VaultState {
    switch (action) {
      case 'START_SELECTION':
        if (this.state.status !== 'idle') {
          throw new Error(`Invalid transition: ${this.state.status} -> selecting`);
        }
        this.state = {
          ...this.state,
          status: 'selecting',
          progress: 10,
          statusMessage: 'Selecting UTXOs...',
          error: null,
          errorMessage: null,
        };
        break;

      case 'SELECTION_COMPLETE':
        if (this.state.status !== 'selecting') {
          throw new Error(`Invalid transition: ${this.state.status} -> ready`);
        }
        this.state = {
          ...this.state,
          status: 'ready',
          progress: 20,
          statusMessage: 'UTXOs selected',
        };
        break;

      case 'START_BUILD':
        if (this.state.status !== 'ready') {
          throw new Error(`Invalid transition: ${this.state.status} -> building`);
        }
        this.state = {
          ...this.state,
          status: 'building',
          progress: 30,
          statusMessage: 'Building spell...',
        };
        break;

      case 'BUILD_COMPLETE':
        if (this.state.status !== 'building') {
          throw new Error(`Invalid transition: ${this.state.status} -> proving`);
        }
        this.state = {
          ...this.state,
          status: 'proving',
          progress: 40,
          statusMessage: 'Generating ZK proof...',
        };
        break;

      case 'PROVE_PROGRESS':
        if (this.state.status !== 'proving') {
          throw new Error('Can only update progress while proving');
        }
        this.state = {
          ...this.state,
          progress: Math.min(70, 40 + (payload?.percent as number) * 0.3),
        };
        break;

      case 'PROVE_COMPLETE':
        if (this.state.status !== 'proving') {
          throw new Error(`Invalid transition: ${this.state.status} -> signing`);
        }
        this.state = {
          ...this.state,
          status: 'signing',
          progress: 75,
          statusMessage: 'Sign in wallet...',
        };
        break;

      case 'SIGN_COMPLETE':
        if (this.state.status !== 'signing') {
          throw new Error(`Invalid transition: ${this.state.status} -> broadcasting`);
        }
        this.state = {
          ...this.state,
          status: 'broadcasting',
          progress: 85,
          statusMessage: 'Broadcasting transactions...',
        };
        break;

      case 'BROADCAST_COMPLETE':
        if (this.state.status !== 'broadcasting') {
          throw new Error(`Invalid transition: ${this.state.status} -> success`);
        }
        this.state = {
          ...this.state,
          status: 'success',
          progress: 100,
          statusMessage: 'Vault opened successfully!',
        };
        break;

      case 'ERROR':
        this.state = {
          ...this.state,
          status: 'error',
          error: payload?.type as VaultErrorType,
          errorMessage: payload?.message as string,
          progress: this.state.progress,
        };
        break;

      case 'WAIT':
        this.state = {
          ...this.state,
          status: 'waiting',
          retryAfter: payload?.retryAfter as number,
          statusMessage: `Waiting ${Math.ceil((payload?.retryAfter as number) / 60000)} minutes...`,
        };
        break;

      case 'RESET':
        this.state = {
          status: 'idle',
          error: null,
          errorMessage: null,
          progress: 0,
          statusMessage: '',
          retryAfter: null,
        };
        break;

      default:
        throw new Error(`Unknown action: ${action}`);
    }

    return this.getState();
  }
}

describe('VaultStateMachine', () => {
  let machine: VaultStateMachine;

  beforeEach(() => {
    machine = new VaultStateMachine();
  });

  describe('initial state', () => {
    it('starts in idle state', () => {
      const state = machine.getState();

      expect(state.status).toBe('idle');
      expect(state.error).toBeNull();
      expect(state.progress).toBe(0);
    });
  });

  describe('happy path transitions', () => {
    it('transitions through complete flow', () => {
      // Start selection
      let state = machine.transition('START_SELECTION');
      expect(state.status).toBe('selecting');
      expect(state.progress).toBe(10);

      // Selection complete
      state = machine.transition('SELECTION_COMPLETE');
      expect(state.status).toBe('ready');
      expect(state.progress).toBe(20);

      // Start build
      state = machine.transition('START_BUILD');
      expect(state.status).toBe('building');
      expect(state.progress).toBe(30);

      // Build complete -> proving
      state = machine.transition('BUILD_COMPLETE');
      expect(state.status).toBe('proving');
      expect(state.progress).toBe(40);

      // Prove complete -> signing
      state = machine.transition('PROVE_COMPLETE');
      expect(state.status).toBe('signing');
      expect(state.progress).toBe(75);

      // Sign complete -> broadcasting
      state = machine.transition('SIGN_COMPLETE');
      expect(state.status).toBe('broadcasting');
      expect(state.progress).toBe(85);

      // Broadcast complete -> success
      state = machine.transition('BROADCAST_COMPLETE');
      expect(state.status).toBe('success');
      expect(state.progress).toBe(100);
    });
  });

  describe('progress updates', () => {
    it('updates progress during proving', () => {
      machine.transition('START_SELECTION');
      machine.transition('SELECTION_COMPLETE');
      machine.transition('START_BUILD');
      machine.transition('BUILD_COMPLETE');

      // Update progress at 50%
      let state = machine.transition('PROVE_PROGRESS', { percent: 50 });
      expect(state.progress).toBe(55); // 40 + 50 * 0.3 = 55

      // Update progress at 100%
      state = machine.transition('PROVE_PROGRESS', { percent: 100 });
      expect(state.progress).toBe(70); // 40 + 100 * 0.3 = 70
    });

    it('throws when updating progress outside proving state', () => {
      expect(() => machine.transition('PROVE_PROGRESS', { percent: 50 })).toThrow();
    });
  });

  describe('error handling', () => {
    it('transitions to error state with type', () => {
      machine.transition('START_SELECTION');

      const state = machine.transition('ERROR', {
        type: 'insufficient_funds',
        message: 'Not enough BTC',
      });

      expect(state.status).toBe('error');
      expect(state.error).toBe('insufficient_funds');
      expect(state.errorMessage).toBe('Not enough BTC');
    });

    it('handles user_rejected error', () => {
      machine.transition('START_SELECTION');
      machine.transition('SELECTION_COMPLETE');
      machine.transition('START_BUILD');
      machine.transition('BUILD_COMPLETE');
      machine.transition('PROVE_COMPLETE');

      const state = machine.transition('ERROR', {
        type: 'user_rejected',
        message: 'User cancelled signing',
      });

      expect(state.status).toBe('error');
      expect(state.error).toBe('user_rejected');
    });

    it('handles broadcast_failed error', () => {
      machine.transition('START_SELECTION');
      machine.transition('SELECTION_COMPLETE');
      machine.transition('START_BUILD');
      machine.transition('BUILD_COMPLETE');
      machine.transition('PROVE_COMPLETE');
      machine.transition('SIGN_COMPLETE');

      const state = machine.transition('ERROR', {
        type: 'broadcast_failed',
        message: 'Transaction rejected by mempool',
      });

      expect(state.status).toBe('error');
      expect(state.error).toBe('broadcast_failed');
    });
  });

  describe('waiting state', () => {
    it('transitions to waiting with retry timer', () => {
      machine.transition('START_SELECTION');

      const state = machine.transition('WAIT', {
        retryAfter: 1800000, // 30 minutes
      });

      expect(state.status).toBe('waiting');
      expect(state.retryAfter).toBe(1800000);
      expect(state.statusMessage).toContain('30 minutes');
    });
  });

  describe('reset', () => {
    it('resets from any state', () => {
      machine.transition('START_SELECTION');
      machine.transition('SELECTION_COMPLETE');
      machine.transition('START_BUILD');

      const state = machine.transition('RESET');

      expect(state.status).toBe('idle');
      expect(state.progress).toBe(0);
      expect(state.error).toBeNull();
    });

    it('resets from error state', () => {
      machine.transition('START_SELECTION');
      machine.transition('ERROR', {
        type: 'network_error',
        message: 'Connection failed',
      });

      const state = machine.transition('RESET');

      expect(state.status).toBe('idle');
      expect(state.error).toBeNull();
    });
  });

  describe('invalid transitions', () => {
    it('throws on invalid transition from idle', () => {
      expect(() => machine.transition('SELECTION_COMPLETE')).toThrow();
      expect(() => machine.transition('START_BUILD')).toThrow();
      expect(() => machine.transition('PROVE_COMPLETE')).toThrow();
    });

    it('throws when skipping states', () => {
      machine.transition('START_SELECTION');

      // Can't skip to building
      expect(() => machine.transition('START_BUILD')).toThrow();
    });

    it('throws on backward transitions', () => {
      machine.transition('START_SELECTION');
      machine.transition('SELECTION_COMPLETE');
      machine.transition('START_BUILD');

      // Can't go back to selecting
      expect(() => machine.transition('START_SELECTION')).toThrow();
    });
  });

  describe('status messages', () => {
    it('provides human-readable status messages', () => {
      expect(machine.transition('START_SELECTION').statusMessage).toBe('Selecting UTXOs...');

      machine.transition('SELECTION_COMPLETE');
      expect(machine.transition('START_BUILD').statusMessage).toBe('Building spell...');

      machine.transition('BUILD_COMPLETE');
      expect(machine.getState().statusMessage).toBe('Generating ZK proof...');

      machine.transition('PROVE_COMPLETE');
      expect(machine.getState().statusMessage).toBe('Sign in wallet...');

      machine.transition('SIGN_COMPLETE');
      expect(machine.getState().statusMessage).toBe('Broadcasting transactions...');

      machine.transition('BROADCAST_COMPLETE');
      expect(machine.getState().statusMessage).toBe('Vault opened successfully!');
    });
  });
});

describe('VaultStateMachine Error Recovery', () => {
  let machine: VaultStateMachine;

  beforeEach(() => {
    machine = new VaultStateMachine();
  });

  it('allows retry after user rejection', () => {
    // Go through flow until signing
    machine.transition('START_SELECTION');
    machine.transition('SELECTION_COMPLETE');
    machine.transition('START_BUILD');
    machine.transition('BUILD_COMPLETE');
    machine.transition('PROVE_COMPLETE');

    // User rejects
    machine.transition('ERROR', { type: 'user_rejected', message: 'Cancelled' });
    expect(machine.getState().status).toBe('error');

    // Reset and retry
    machine.transition('RESET');
    expect(machine.getState().status).toBe('idle');

    // Can start new flow
    const state = machine.transition('START_SELECTION');
    expect(state.status).toBe('selecting');
  });

  it('preserves progress on error', () => {
    machine.transition('START_SELECTION');
    machine.transition('SELECTION_COMPLETE');
    machine.transition('START_BUILD');
    machine.transition('BUILD_COMPLETE');

    // Error during proving
    const state = machine.transition('ERROR', {
      type: 'network_error',
      message: 'Prover timeout',
    });

    // Progress preserved at 40 (proving start)
    expect(state.progress).toBe(40);
  });
});
