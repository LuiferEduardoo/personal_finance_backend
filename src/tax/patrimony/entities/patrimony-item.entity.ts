import {
  Field,
  Float,
  ID,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { NumericTransformer } from '../../../common/transformers/numeric.transformer';
import { PaymentMethod } from '../../../payment-methods/entities/payment-method.entity';
import { User } from '../../../users/entities/user.entity';
import { effectiveValue } from '../patrimony-value';
import { PatrimonySnapshot } from './patrimony-snapshot.entity';

export enum PatrimonyItemKind {
  ASSET = 'asset',
  LIABILITY = 'liability',
}

export enum PatrimonyItemCategory {
  BANK_ACCOUNT = 'bank_account',
  CREDIT_CARD = 'credit_card',
  REAL_ESTATE = 'real_estate',
  VEHICLE = 'vehicle',
  INVESTMENT = 'investment',
  CDT = 'cdt',
  THIRD_PARTY_DEBT = 'third_party_debt',
  LOAN = 'loan',
  OTHER = 'other',
}

export enum PatrimonyItemSource {
  // created by preloadPatrimonySnapshot; auto_value is refreshed on preload
  AUTO = 'auto',
  // created by the user; only declared_value
  MANUAL = 'manual',
}

registerEnumType(PatrimonyItemKind, { name: 'PatrimonyItemKind' });
registerEnumType(PatrimonyItemCategory, { name: 'PatrimonyItemCategory' });
registerEnumType(PatrimonyItemSource, { name: 'PatrimonyItemSource' });

const money = () => ({
  type: 'numeric' as const,
  precision: 16,
  scale: 2,
  nullable: true,
  transformer: new NumericTransformer(),
});

// One asset or liability of a patrimony snapshot. Values are always >= 0 (a
// liability is positive). auto_value comes from the app's data and is the
// only column a preload rewrites; declared_value is the user's figure (e.g.
// the bank certificate) and, when set, wins.
//
// source_ref identifies the origin of an AUTO item (bank_account:<id>,
// loan:<id>, investment:<id>) so a preload updates it instead of duplicating.
@ObjectType()
@Entity('patrimony_items')
@Index('idx_patrimony_items_snapshot', ['snapshotId'])
@Index('uq_patrimony_items_source_ref', ['snapshotId', 'sourceRef'], {
  unique: true,
  where: '"source_ref" IS NOT NULL',
})
@Check(
  'patrimony_items_values_check',
  '("auto_value" IS NULL OR "auto_value" >= 0) AND ("declared_value" IS NULL OR "declared_value" >= 0)',
)
export class PatrimonyItem {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_patrimony_items',
  })
  id: string;

  @ManyToOne(() => PatrimonySnapshot, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'snapshot_id',
    foreignKeyConstraintName: 'FK_patrimony_items_snapshot',
  })
  snapshot: PatrimonySnapshot;

  @Field(() => ID)
  @Column({ name: 'snapshot_id', type: 'uuid' })
  snapshotId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'FK_patrimony_items_user',
  })
  user: User;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Field(() => PatrimonyItemKind)
  @Column({
    type: 'enum',
    enum: PatrimonyItemKind,
    enumName: 'patrimony_item_kind',
  })
  kind: PatrimonyItemKind;

  @Field(() => PatrimonyItemCategory)
  @Column({
    type: 'enum',
    enum: PatrimonyItemCategory,
    enumName: 'patrimony_item_category',
  })
  category: PatrimonyItemCategory;

  @Field(() => PatrimonyItemSource)
  @Column({
    type: 'enum',
    enum: PatrimonyItemSource,
    enumName: 'patrimony_item_source',
  })
  source: PatrimonyItemSource;

  @Field(() => String, { nullable: true })
  @Column({ name: 'source_ref', type: 'text', nullable: true })
  sourceRef: string | null;

  @ManyToOne(() => PaymentMethod, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'account_id',
    foreignKeyConstraintName: 'FK_patrimony_items_account',
  })
  account: PaymentMethod | null;

  @Field(() => ID, { nullable: true })
  @Column({ name: 'account_id', type: 'uuid', nullable: true })
  accountId: string | null;

  @Field()
  @Column({ type: 'text' })
  description: string;

  @Field(() => Float, {
    nullable: true,
    description: 'Value computed from the app data (refreshed by preload)',
  })
  @Column({ name: 'auto_value', ...money() })
  autoValue: number | null;

  @Field(() => String, {
    nullable: true,
    description: 'Date of the data behind autoValue (last balance, snapshot)',
  })
  @Column({ name: 'auto_as_of', type: 'date', nullable: true })
  autoAsOf: string | null;

  @Field(() => Float, {
    nullable: true,
    description:
      'Value declared by the user (e.g. bank certificate); wins over autoValue',
  })
  @Column({ name: 'declared_value', ...money() })
  declaredValue: number | null;

  @Field(() => String, { nullable: true })
  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Field()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Field()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Field(() => Float, { description: 'declaredValue ?? autoValue ?? 0' })
  get effectiveValue(): number {
    return effectiveValue(this);
  }
}
