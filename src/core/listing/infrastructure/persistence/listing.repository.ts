//src/subgraphs/listing/infrastructure/persistence/listing.repository.ts

import { injectable, inject } from "tsyringe";
import { Op, Sequelize } from "sequelize";

import { ListingMapper } from "../mappers/listing.mapper";
import {
  IListingRepository,
  SearchListingsQuery,
} from "../../domain/entities/IListingRepository";

import { TOKENS_LISTING } from "@/modules/tokens/listing.tokens";

import ListingModel from "../models/listing.model";
import ListingCategories from "../models/listingCategories.model";
import ListingAmenity from "../models/listingAmenities.model";


import { Listing } from "../../domain/entities/listing";

import { PictureModel } from "../models/picture.model";
import PictureMapper from "../mappers/picture.mapper";

@injectable()
export class ListingRepository implements IListingRepository {
  constructor(
    @inject(TOKENS_LISTING.models.listingModel)
    private model: typeof ListingModel,

    @inject(TOKENS_LISTING.models.listingCategoriesModel)
    private listingCategoryModel: typeof ListingCategories,

    @inject(TOKENS_LISTING.models.listingAmenityModel)
    private listingAmenityModel: typeof ListingAmenity,

    @inject(TOKENS_LISTING.sequelize)
    private sequelize: Sequelize,
  ) { }

  private async loadListingRelations(
    listingIds: string[],
  ): Promise<{
    categoryMap: Map<string, string[]>;
    amenityMap: Map<string, string[]>;
  }> {
    const categoryMap = new Map<string, string[]>();
    const amenityMap = new Map<string, string[]>();

    if (listingIds.length === 0) {
      return { categoryMap, amenityMap };
    }

    const [categoryRows, amenityRows] = await Promise.all([
      this.listingCategoryModel.findAll({
        where: { listingId: listingIds },
      }),

      this.listingAmenityModel.findAll({
        where: { listingId: listingIds },
      }),
    ]);

    for (const row of categoryRows as any[]) {
      const list = categoryMap.get(row.listingId) ?? [];
      list.push(row.categoryId);
      categoryMap.set(row.listingId, list);
    }

    for (const row of amenityRows as any[]) {
      const list = amenityMap.get(row.listingId) ?? [];
      list.push(row.amenityId);
      amenityMap.set(row.listingId, list);
    }

    return { categoryMap, amenityMap };
  }
  // =========================
  // Find All
  // =========================

  async findAll(): Promise<Listing[]> {
    const records = await this.model.findAll({
      include: [
        {
          model: PictureModel,
          as: "pictures",
        },
      ],
    });

    const listingIds = records.map((record) => record.id);

    const { categoryMap, amenityMap } =
      await this.loadListingRelations(listingIds);

    return records.map((record) => {
      const json = record.toJSON();

      return ListingMapper.toDomain({
        ...json,
        categoryIds: categoryMap.get(json.id) ?? [],
        amenityIds: amenityMap.get(json.id) ?? [],
      });
    });
  }

  // =========================
  // Find All With Pictures
  // =========================

  async findAllWithPictures(): Promise<Listing[]> {
    const records = await this.model.findAll({
      include: [
        {
          model: PictureModel,
          as: "pictures",
        },
      ],
    });

    return records.map((record) =>
      ListingMapper.toDomain(record),
    );
  }

  // =========================
  // Create
  // =========================

 async create(listing: Listing): Promise<Listing> {
  const transaction = await this.sequelize.transaction();

  // 1. Transaction: only handle database writes
  try {
    // Create listing
    const listingData =
      ListingMapper.toPersistence(listing);

    await this.model.create(
      listingData as any,
      { transaction },
    );

    // Save categories
    if (listing.categoryIds.length > 0) {
      await this.listingCategoryModel.bulkCreate(
        listing.categoryIds.map((categoryId) => ({
          listingId: listing.id,
          categoryId,
        })),
        { transaction },
      );
    }

    // Save amenities
    if (listing.amenityIds.length > 0) {
      await this.listingAmenityModel.bulkCreate(
        listing.amenityIds.map((amenityId) => ({
          listingId: listing.id,
          amenityId,
        })),
        { transaction },
      );
    }

    // Save pictures
    for (const picture of listing.pictures) {
      await PictureModel.create(
        PictureMapper.toPersistence(picture),
        { transaction },
      );
    }

    // Commit only after all writes succeed
    await transaction.commit();

  } catch (error) {
    await transaction.rollback();
    throw error;
  }

  // 2. Reload listing AFTER transaction has committed
  const created = await this.model.findByPk(
    listing.id,
    {
      include: [
        {
          model: PictureModel,
          as: "pictures",
        },
      ],
    },
  );

  if (!created) {
    throw new Error(
      `Listing ${listing.id} was created but could not be reloaded`,
    );
  }

  // 3. Reload category and amenity relations
  const { categoryMap, amenityMap } =
    await this.loadListingRelations([listing.id]);

  const json = created.toJSON();

  return ListingMapper.toDomain({
    ...json,
    categoryIds: categoryMap.get(listing.id) ?? [],
    amenityIds: amenityMap.get(listing.id) ?? [],
  });
}

  // =========================
  // Update
  // =========================
async update(
  id: string,
  listing: Listing,
): Promise<boolean> {
  const transaction = await this.sequelize.transaction();

  try {
    // 1. Update listings table
    const raw = ListingMapper.toPersistence(listing);

    const [affectedCount] = await this.model.update(
      raw as any,
      {
        where: { id },
        transaction,
      },
    );

    // Listing does not exist
    if (affectedCount === 0) {
      await transaction.commit();
      return false;
    }

    // 2. Update listing_categories
    await this.listingCategoryModel.destroy({
      where: { listingId: id },
      transaction,
    });

    if (listing.categoryIds.length > 0) {
      await this.listingCategoryModel.bulkCreate(
        listing.categoryIds.map((categoryId) => ({
          listingId: id,
          categoryId,
        })),
        { transaction },
      );
    }

    // 3. Update listing_amenities
    await this.listingAmenityModel.destroy({
      where: { listingId: id },
      transaction,
    });

    if (listing.amenityIds.length > 0) {
      await this.listingAmenityModel.bulkCreate(
        listing.amenityIds.map((amenityId) => ({
          listingId: id,
          amenityId,
        })),
        { transaction },
      );
    }

    // 4. Commit transaction
    await transaction.commit();

    return true;

  } catch (error) {
 await transaction.rollback();

    throw error;
  }
}

  // =========================
  // Delete
  // =========================

  async delete(id: string): Promise<boolean> {
    const deletedCount =
      await this.model.destroy({
        where: { id },
      });

    return deletedCount > 0;
  }

  // =========================
  // Find By ID
  // =========================

  async findById(
    id: string,
  ): Promise<Listing | null> {
    const listing = await this.model.findByPk(
      id,
      {
        include: [
          {
            model: PictureModel,
            as: "pictures",
          },
        ],
      },
    );

    if (!listing) {
      return null;
    }

    const categoryRows =
      await this.listingCategoryModel.findAll({
        where: { listingId: id },
      });

    const categoryIds = categoryRows.map(
      (row: any) => row.categoryId,
    );

    const amenityRows =
      await this.listingAmenityModel.findAll({
        where: { listingId: id },
      });

    const amenityIds = amenityRows.map(
      (row: any) => row.amenityId,
    );

    return ListingMapper.toDomain({
      ...listing.toJSON(),
      categoryIds,
      amenityIds,
    });
  }

  // =========================
  // Find By Owner
  // =========================

  async findByOwnerId(
    ownerId: string,
    tenantId: string,
  ): Promise<Listing[]> {
    const records = await this.model.findAll({
      where: { ownerId, tenantId },
      include: [
        {
          model: PictureModel,
          as: "pictures",
        },
      ],
    });

    const listingIds = records.map((record) => record.id);

    const { categoryMap, amenityMap } =
      await this.loadListingRelations(listingIds);

    return records.map((record) => {
      const json = record.toJSON();

      return ListingMapper.toDomain({
        ...json,
        categoryIds: categoryMap.get(json.id) ?? [],
        amenityIds: amenityMap.get(json.id) ?? [],
      });
    });
  }

  // =========================
  // Find Featured
  // =========================
async findFeatured(
  limit: number = 6,
): Promise<Listing[]> {
  const records = await this.model.findAll({
    where: {
      isFeatured: true,
    },
    include: [
      {
        model: PictureModel,
        as: "pictures",
      },
    ],
    limit,
    order: [["createdAt", "DESC"]],
  });

  const listingIds = records.map((record) => record.id);

  const { categoryMap, amenityMap } =
    await this.loadListingRelations(listingIds);

  return records.map((record) => {
    const json = record.toJSON();

    return ListingMapper.toDomain({
      ...json,
      categoryIds: categoryMap.get(json.id) ?? [],
      amenityIds: amenityMap.get(json.id) ?? [],
    });
  });
}

  // =========================
  // Search
  // =========================

  async search(query: SearchListingsQuery,
  ): Promise<Listing[]> {
    const where: any = {};

    console.log(
      "[LOCATION DEBUG] Listing search where:",
      JSON.stringify(where, null, 2)
    );
    // Location filter
    if (query.locationIds?.length) {
      // Match any of the supplied location IDs
      where.locationId = {
        [Op.in]: query.locationIds,
      };
    } else if (query.locationId) {
      // Backward compatibility: support a single location ID
      where.locationId = query.locationId;
    }

    // Customer count
    if (query.customerCount) {
      where.numOfCustomers = {
        [Op.gte]: query.customerCount,
      };
    }

    // Price range
    if (
      query.minPrice !== undefined ||
      query.maxPrice !== undefined
    ) {
      where.pricePerNight = {};

      if (query.minPrice !== undefined) {
        where.pricePerNight[Op.gte] =
          query.minPrice;
      }

      if (query.maxPrice !== undefined) {
        where.pricePerNight[Op.lte] =
          query.maxPrice;
      }
    }

    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    // ========================================
    // LOCATION FILTER DEBUG
    // ========================================

    console.log("\n========== LOCATION FILTER DEBUG ==========");

    // 1. 查看完整 where 对象
    console.log("[DEBUG] where object:");
    console.dir(where, {
      depth: null,
      colors: true,
    });

    // 2. 查看 where 的所有 key（包括 Symbol）
    console.log("[DEBUG] where keys:");
    console.log(Reflect.ownKeys(where));

    // 3. 查看 locationId 条件
    console.log("[DEBUG] locationId condition:");
    console.dir(where.locationId, {
      depth: null,
      colors: true,
    });

    // 4. 查看 locationId 条件中的所有 key（包括 Symbol）
    console.log("[DEBUG] locationId symbol keys:");
    console.log(
      where.locationId
        ? Reflect.ownKeys(where.locationId)
        : []
    );

    // 5. 直接读取 Op.in 对应的 UUID 数组
    console.log("[DEBUG] Op.in values:");
    console.log(
      where.locationId?.[Op.in]
    );

    console.log("========== END LOCATION FILTER DEBUG ==========\n");
    const records = await this.model.findAll({
      where,
      include: [
        {
          model: PictureModel,
          as: "pictures",
        },
      ],
      limit,
      offset,
      order: [["createdAt", "DESC"]],
    });
const listingIds = records.map((record) => record.id);

const { categoryMap, amenityMap } =
  await this.loadListingRelations(listingIds);

const domainListings = records.map((record) => {
  const json = record.toJSON();

  return ListingMapper.toDomain({
    ...json,
    categoryIds: categoryMap.get(json.id) ?? [],
    amenityIds: amenityMap.get(json.id) ?? [],
  });
});

return domainListings;
  }
}