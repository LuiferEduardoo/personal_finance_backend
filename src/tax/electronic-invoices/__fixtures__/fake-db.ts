import { ElectronicInvoiceFile } from '../entities/electronic-invoice-file.entity';
import { ElectronicInvoice } from '../entities/electronic-invoice.entity';
import {
  TaxMailScanMessage,
  TaxMailScanStatus,
} from '../entities/tax-mail-scan-message.entity';

type Row = Record<string, unknown> & { id: string };

interface BuilderState {
  op?: 'insert' | 'update';
  entity?: unknown;
  values?: Record<string, unknown> | Record<string, unknown>[];
  set?: Record<string, unknown>;
  params?: Record<string, unknown>;
}

// In-memory stand-in for the TypeORM query builders used by the electronic
// invoice store and the fiscal scan. It honours the two unique keys that make
// them idempotent: (user_id, cufe) and (connection_id, gmail_message_id).
export class FakeTaxDb {
  invoices: Row[] = [];
  files: Row[] = [];
  locks: Row[] = [];
  private sequence = 0;

  builder() {
    const state: BuilderState = {};
    const builder = {
      insert: () => {
        state.op = 'insert';
        return builder;
      },
      into: (entity: unknown) => {
        state.entity = entity;
        return builder;
      },
      update: (entity: unknown) => {
        state.op = 'update';
        state.entity = entity;
        return builder;
      },
      values: (values: BuilderState['values']) => {
        state.values = values;
        return builder;
      },
      set: (values: Record<string, unknown>) => {
        state.set = values;
        return builder;
      },
      where: (_sql: string, params: Record<string, unknown>) => {
        state.params = params;
        return builder;
      },
      orIgnore: () => builder,
      returning: () => builder,
      execute: () => Promise.resolve(this.execute(state)),
    };
    return builder;
  }

  // what ElectronicInvoiceStoreService needs from its repository
  invoicesRepository() {
    return {
      manager: {
        transaction: <T>(
          work: (manager: { createQueryBuilder: () => unknown }) => Promise<T>,
        ) => work({ createQueryBuilder: () => this.builder() }),
      },
    };
  }

  // what ElectronicInvoiceScanService needs from its repository
  scanRepository() {
    return {
      createQueryBuilder: () => this.builder(),
      update: jest.fn(
        (where: { id: string }, changes: Record<string, unknown>) => {
          const lock = this.locks.find((row) => row.id === where.id);
          if (lock) {
            Object.assign(lock, changes);
          }
          return Promise.resolve({});
        },
      ),
    };
  }

  private nextId(prefix: string): string {
    this.sequence += 1;
    return `${prefix}-${this.sequence}`;
  }

  private execute(state: BuilderState): { raw: { id: string }[] } {
    if (state.entity === ElectronicInvoice) {
      return state.op === 'insert'
        ? this.insertInvoice(state.values as Record<string, unknown>)
        : this.linkExpense(state);
    }
    if (state.entity === ElectronicInvoiceFile) {
      for (const file of state.values as Record<string, unknown>[]) {
        this.files.push({ id: this.nextId('file'), ...file });
      }
      return { raw: [] };
    }
    if (state.entity === TaxMailScanMessage) {
      return state.op === 'insert'
        ? this.insertLock(state.values as Record<string, unknown>)
        : this.reclaimLock(state);
    }
    throw new Error('unexpected entity');
  }

  private insertInvoice(values: Record<string, unknown>) {
    const exists = this.invoices.some(
      (row) => row.userId === values.userId && row.cufe === values.cufe,
    );
    if (exists) {
      return { raw: [] };
    }
    const id = this.nextId('invoice');
    this.invoices.push({ id, ...values });
    return { raw: [{ id }] };
  }

  private linkExpense(state: BuilderState) {
    const row = this.invoices.find(
      (invoice) =>
        invoice.userId === state.params?.userId &&
        invoice.cufe === state.params?.cufe &&
        invoice.expenseId == null,
    );
    if (row) {
      Object.assign(row, state.set);
    }
    return { raw: [] };
  }

  private insertLock(values: Record<string, unknown>) {
    const exists = this.locks.some(
      (row) =>
        row.connectionId === values.connectionId &&
        row.gmailMessageId === values.gmailMessageId,
    );
    if (exists) {
      return { raw: [] };
    }
    const id = this.nextId('lock');
    this.locks.push({ id, ...values });
    return { raw: [{ id }] };
  }

  // only FAILED rows are reclaimable here (no clock in the fake)
  private reclaimLock(state: BuilderState) {
    const row = this.locks.find(
      (lock) =>
        lock.connectionId === state.params?.connectionId &&
        lock.gmailMessageId === state.params?.messageId &&
        lock.status === TaxMailScanStatus.FAILED,
    );
    if (!row) {
      return { raw: [] };
    }
    Object.assign(row, state.set);
    return { raw: [{ id: row.id }] };
  }
}
