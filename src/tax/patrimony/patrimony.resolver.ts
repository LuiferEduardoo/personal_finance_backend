import { UseGuards } from '@nestjs/common';
import {
  Args,
  Float,
  ID,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { JwtPayload } from '../../auth/auth.service';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Scopes } from '../../auth/decorators/scopes.decorator';
import { GqlAuthGuard } from '../../auth/guards/gql-auth.guard';
import { ApiScope } from '../../common/enums/api-scope.enum';
import {
  CreatePatrimonyItemInput,
  PatrimonySummary,
  UpdatePatrimonyItemInput,
} from './dto/patrimony.dto';
import { PatrimonyItemFile } from './entities/patrimony-item-file.entity';
import { PatrimonyItem } from './entities/patrimony-item.entity';
import {
  PatrimonySnapshot,
  PatrimonySnapshotStatus,
} from './entities/patrimony-snapshot.entity';
import { PatrimonyFileInfo, PatrimonyService } from './patrimony.service';

// files preloaded for the items of a snapshot (avoids one query per item)
type WithFiles = PatrimonyItem & { preloadedFiles?: PatrimonyFileInfo[] };

@Resolver(() => PatrimonySnapshot)
@UseGuards(GqlAuthGuard)
export class PatrimonyResolver {
  constructor(private readonly patrimonyService: PatrimonyService) {}

  @Query(() => PatrimonySnapshot, {
    nullable: true,
    description: 'Patrimony at Dec 31 of a fiscal year (null until created)',
  })
  @Scopes(ApiScope.TAX_READ)
  patrimonySnapshot(
    @CurrentUser() user: JwtPayload,
    @Args('fiscalYear', { type: () => Int }) fiscalYear: number,
  ): Promise<PatrimonySnapshot | null> {
    return this.patrimonyService.findSnapshot(user.sub, fiscalYear);
  }

  @Mutation(() => PatrimonySnapshot, {
    description:
      'Creates or refreshes the automatic items (bank balances, loans, investments at Dec 31). Idempotent: never overwrites declared values or manual items',
  })
  @Scopes(ApiScope.TAX_WRITE)
  preloadPatrimonySnapshot(
    @CurrentUser() user: JwtPayload,
    @Args('fiscalYear', { type: () => Int }) fiscalYear: number,
  ): Promise<PatrimonySnapshot> {
    return this.patrimonyService.preload(user.sub, fiscalYear);
  }

  @Mutation(() => PatrimonySnapshot, {
    description: 'CLOSED freezes the snapshot; DRAFT reopens it',
  })
  @Scopes(ApiScope.TAX_WRITE)
  setPatrimonySnapshotStatus(
    @CurrentUser() user: JwtPayload,
    @Args('fiscalYear', { type: () => Int }) fiscalYear: number,
    @Args('status', { type: () => PatrimonySnapshotStatus })
    status: PatrimonySnapshotStatus,
  ): Promise<PatrimonySnapshot> {
    return this.patrimonyService.setStatus(user.sub, fiscalYear, status);
  }

  @Mutation(() => PatrimonyItem, {
    description:
      'Adds a manual asset or liability (creates the snapshot if missing)',
  })
  @Scopes(ApiScope.TAX_WRITE)
  createPatrimonyItem(
    @CurrentUser() user: JwtPayload,
    @Args('input') input: CreatePatrimonyItemInput,
  ): Promise<PatrimonyItem> {
    return this.patrimonyService.createItem(user.sub, input);
  }

  @Mutation(() => PatrimonyItem)
  @Scopes(ApiScope.TAX_WRITE)
  updatePatrimonyItem(
    @CurrentUser() user: JwtPayload,
    @Args('id', { type: () => ID }) id: string,
    @Args('input') input: UpdatePatrimonyItemInput,
  ): Promise<PatrimonyItem> {
    return this.patrimonyService.updateItem(user.sub, id, input);
  }

  @Mutation(() => PatrimonyItem, {
    description:
      'Sets the declared value (e.g. from the bank certificate); null clears it on an automatic item',
  })
  @Scopes(ApiScope.TAX_WRITE)
  setPatrimonyItemDeclaredValue(
    @CurrentUser() user: JwtPayload,
    @Args('id', { type: () => ID }) id: string,
    @Args('declaredValue', { type: () => Float, nullable: true })
    declaredValue: number | null,
  ): Promise<PatrimonyItem> {
    return this.patrimonyService.setDeclaredValue(
      user.sub,
      id,
      declaredValue ?? null,
    );
  }

  @Mutation(() => Boolean, { description: 'Removes a manual item' })
  @Scopes(ApiScope.TAX_WRITE)
  removePatrimonyItem(
    @CurrentUser() user: JwtPayload,
    @Args('id', { type: () => ID }) id: string,
  ): Promise<boolean> {
    return this.patrimonyService.removeItem(user.sub, id);
  }

  @ResolveField(() => [PatrimonyItem])
  async items(
    @CurrentUser() user: JwtPayload,
    @Parent() snapshot: PatrimonySnapshot,
  ): Promise<PatrimonyItem[]> {
    const items = await this.patrimonyService.items(user.sub, snapshot.id);
    const files = await this.patrimonyService.fileInfos(
      items.map((item) => item.id),
    );
    for (const item of items as WithFiles[]) {
      item.preloadedFiles = files.get(item.id) ?? [];
    }
    return items;
  }

  @ResolveField(() => PatrimonySummary)
  summary(
    @CurrentUser() user: JwtPayload,
    @Parent() snapshot: PatrimonySnapshot,
  ): Promise<PatrimonySummary> {
    return this.patrimonyService.summary(
      user.sub,
      snapshot,
    ) as Promise<PatrimonySummary>;
  }
}

@Resolver(() => PatrimonyItem)
@UseGuards(GqlAuthGuard)
export class PatrimonyItemResolver {
  constructor(private readonly patrimonyService: PatrimonyService) {}

  @ResolveField(() => [PatrimonyItemFile], {
    description:
      'Support PDFs; upload with POST /tax/patrimony/items/:id/files, download with GET /tax/patrimony/files/:fileId',
  })
  async files(@Parent() item: WithFiles): Promise<PatrimonyFileInfo[]> {
    if (item.preloadedFiles) {
      return item.preloadedFiles;
    }
    return (
      (await this.patrimonyService.fileInfos([item.id])).get(item.id) ?? []
    );
  }
}
