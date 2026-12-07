import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../../users/entities/user.entity';
import { TaxTag } from './tax-tag.enum';

// Keyword rule that tags bank movements. user_id NULL = global default
// (seeded by the migration, read-only for users).
@ObjectType()
@Entity('tax_tag_rules')
@Index('idx_tax_tag_rules_user', ['userId'])
export class TaxTagRule {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_tax_tag_rules',
  })
  id: string;

  @ManyToOne(() => User, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'FK_tax_tag_rules_user',
  })
  user: User | null;

  @Field(() => ID, { nullable: true, description: 'null = global rule' })
  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  @Field({
    description:
      'Matched as whole words against the description, ignoring case and accents',
  })
  @Column({ type: 'text' })
  keyword: string;

  @Field(() => TaxTag)
  @Column({
    name: 'tax_tag',
    type: 'enum',
    enum: TaxTag,
    enumName: 'tax_tag',
  })
  taxTag: TaxTag;

  @Field(() => Int, { description: 'Higher wins' })
  @Column({ type: 'int', default: 0 })
  priority: number;

  @Field()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Field()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Field({ description: 'Global rules are read-only' })
  get isGlobal(): boolean {
    return this.userId === null;
  }
}
