import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../../users/entities/user.entity';

export enum PatrimonySnapshotStatus {
  DRAFT = 'draft',
  // frozen: no preload, item or support changes until reopened
  CLOSED = 'closed',
}

registerEnumType(PatrimonySnapshotStatus, { name: 'PatrimonySnapshotStatus' });

// Patrimony declared at Dec 31 of a fiscal year (one per user and year).
@ObjectType()
@Entity('patrimony_snapshots')
@Unique('patrimony_snapshots_user_year_unique', ['userId', 'fiscalYear'])
export class PatrimonySnapshot {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_patrimony_snapshots',
  })
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'FK_patrimony_snapshots_user',
  })
  user: User;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Field(() => Int)
  @Column({ name: 'fiscal_year', type: 'smallint' })
  fiscalYear: number;

  @Field({ description: 'Dec 31 of the fiscal year (YYYY-MM-DD)' })
  @Column({ name: 'as_of', type: 'date' })
  asOf: string;

  @Field(() => PatrimonySnapshotStatus)
  @Column({
    type: 'enum',
    enum: PatrimonySnapshotStatus,
    enumName: 'patrimony_snapshot_status',
    default: PatrimonySnapshotStatus.DRAFT,
  })
  status: PatrimonySnapshotStatus;

  @Field(() => Date, {
    nullable: true,
    description: 'Last preloadPatrimonySnapshot run',
  })
  @Column({ name: 'preloaded_at', type: 'timestamptz', nullable: true })
  preloadedAt: Date | null;

  @Field()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Field()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
