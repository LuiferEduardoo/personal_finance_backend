import { DataSource, FindOperator, Repository } from 'typeorm';
import { PaymentMethod } from '../../payment-methods/entities/payment-method.entity';
import { TaxYearConfigService } from '../tax-year-config/tax-year-config.service';
import { PatrimonyItemFile } from './entities/patrimony-item-file.entity';
import {
  PatrimonyItem,
  PatrimonyItemSource,
} from './entities/patrimony-item.entity';
import {
  PatrimonySnapshot,
  PatrimonySnapshotStatus,
} from './entities/patrimony-snapshot.entity';
import { AutoItemSpec } from './patrimony.calculator';
import { PatrimonyService } from './patrimony.service';

type Row = Record<string, unknown>;

// matches {a: 1, id: In([...])} style criteria
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) =>
    value instanceof FindOperator
      ? (value.value as unknown[]).includes(row[key])
      : row[key] === value,
  );
}

// In-memory stand-in for the EntityManager calls the preload makes.
function fakeDb() {
  const tables = new Map<unknown, Row[]>([
    [PatrimonySnapshot, []],
    [PatrimonyItem, []],
    [PatrimonyItemFile, []],
  ]);
  let seq = 0;
  const table = (entity: unknown) => tables.get(entity)!;
  const manager = {
    createQueryBuilder: () => {
      let values: Row = {};
      const builder = {
        insert: () => builder,
        into: () => builder,
        values: (row: Row) => ((values = row), builder),
        orIgnore: () => builder,
        execute: () => {
          const snapshots = table(PatrimonySnapshot);
          if (
            !snapshots.some(
              (s) =>
                s.userId === values.userId &&
                s.fiscalYear === values.fiscalYear,
            )
          ) {
            snapshots.push({
              id: `snap-${++seq}`,
              status: PatrimonySnapshotStatus.DRAFT,
              ...values,
            });
          }
          return Promise.resolve({});
        },
      };
      return builder;
    },
    findOneOrFail: (entity: unknown, options: { where: Row }) =>
      Promise.resolve({
        ...table(entity).find((row) => matches(row, options.where))!,
      }),
    find: (entity: unknown, options: { where: Row }) =>
      Promise.resolve(
        table(entity)
          .filter((row) => matches(row, options.where))
          .map((row) => ({ ...row })),
      ),
    insert: (entity: unknown, rows: Row[]) => {
      for (const row of rows) {
        table(entity).push({ id: `item-${++seq}`, ...row });
      }
      return Promise.resolve({});
    },
    update: (entity: unknown, where: Row, changes: Row) => {
      for (const row of table(entity).filter((r) => matches(r, where))) {
        Object.assign(row, changes);
      }
      return Promise.resolve({});
    },
    delete: (entity: unknown, where: Row) => {
      tables.set(
        entity,
        table(entity).filter((row) => !matches(row, where)),
      );
      return Promise.resolve({});
    },
  };
  const dataSource = {
    transaction: (cb: (m: typeof manager) => Promise<unknown>) => cb(manager),
  };
  return { tables, table, dataSource };
}

const auto = (sourceRef: string, autoValue: number): AutoItemSpec => ({
  sourceRef,
  kind: 'asset',
  category: 'bank_account',
  description: sourceRef,
  accountId: null,
  autoValue,
  autoAsOf: '2027-12-31',
});

function setup() {
  const db = fakeDb();
  const service = new PatrimonyService(
    {} as Repository<PatrimonySnapshot>,
    {} as Repository<PatrimonyItem>,
    {} as Repository<PatrimonyItemFile>,
    {} as Repository<PaymentMethod>,
    {
      findOne: () => Promise.resolve({ fiscalYear: 2027 }),
    } as unknown as TaxYearConfigService,
    db.dataSource as unknown as DataSource,
  );
  const collect = jest.spyOn(service, 'collectAutoItems');
  return { db, service, collect };
}

describe('PatrimonyService.preload', () => {
  it('is idempotent and never overwrites declared values or manual items', async () => {
    const { db, service, collect } = setup();
    collect.mockResolvedValue([
      auto('bank_account:a', 100),
      auto('loan:l', 50),
    ]);

    await service.preload('user-1', 2027);
    await service.preload('user-1', 2027);
    expect(db.table(PatrimonySnapshot)).toHaveLength(1);
    expect(db.table(PatrimonySnapshot)[0].asOf).toBe('2027-12-31');
    expect(db.table(PatrimonyItem)).toHaveLength(2);

    // the user declares a value and adds a manual item
    const bank = db
      .table(PatrimonyItem)
      .find((item) => item.sourceRef === 'bank_account:a')!;
    bank.declaredValue = 120;
    bank.notes = 'certificate';
    db.table(PatrimonyItem).push({
      id: 'manual-1',
      snapshotId: bank.snapshotId,
      userId: 'user-1',
      source: PatrimonyItemSource.MANUAL,
      sourceRef: null,
      declaredValue: 1_000_000,
      autoValue: null,
    });

    // the balances changed and the loan was paid off
    collect.mockResolvedValue([auto('bank_account:a', 130)]);
    await service.preload('user-1', 2027);

    const items = db.table(PatrimonyItem);
    expect(items).toHaveLength(2);
    expect(items.find((item) => item.id === bank.id)).toMatchObject({
      autoValue: 130,
      declaredValue: 120,
      notes: 'certificate',
    });
    expect(items.find((item) => item.id === 'manual-1')).toMatchObject({
      declaredValue: 1_000_000,
    });
  });

  it('rejects a closed snapshot', async () => {
    const { db, service, collect } = setup();
    collect.mockResolvedValue([]);
    await service.preload('user-1', 2027);
    db.table(PatrimonySnapshot)[0].status = PatrimonySnapshotStatus.CLOSED;
    await expect(service.preload('user-1', 2027)).rejects.toThrow(/closed/);
  });
});
