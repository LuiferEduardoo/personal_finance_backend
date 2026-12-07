import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { PatrimonyItem } from './patrimony-item.entity';

// Support PDF of a patrimony item (bank certificate, deed...). bytea like the
// electronic invoice files; the content is only downloaded through REST.
@ObjectType()
@Entity('patrimony_item_files')
@Index('idx_patrimony_item_files_item', ['itemId'])
export class PatrimonyItemFile {
  @Field(() => ID)
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_patrimony_item_files',
  })
  id: string;

  @ManyToOne(() => PatrimonyItem, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'item_id',
    foreignKeyConstraintName: 'FK_patrimony_item_files_item',
  })
  item: PatrimonyItem;

  @Field(() => ID)
  @Column({ name: 'item_id', type: 'uuid' })
  itemId: string;

  @Field()
  @Column({ type: 'text' })
  filename: string;

  @Field()
  @Column({ name: 'mime_type', type: 'text' })
  mimeType: string;

  @Field(() => Int)
  @Column({ name: 'size_bytes', type: 'int' })
  sizeBytes: number;

  @Column({ type: 'bytea' })
  data: Buffer;

  @Field()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
