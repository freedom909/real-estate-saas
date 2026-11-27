//src/core/listing/infrastructure/models/associations.ts


import ListingModel from "./listing.model";
import { PictureModel } from "./picture.model";
import LocationModel from "@/core/location/infrastructure/persistence/location.model";

let associationsInitialized = false;

export function initAssociations(): void {
  if (associationsInitialized) {
    return;
  }

  ListingModel.hasMany(PictureModel, {
    foreignKey: "listingId",
    as: "pictures",
  });

  ListingModel.belongsTo(LocationModel, {
    foreignKey: "locationId",
    as: "location",
  });

  LocationModel.hasMany(ListingModel, {
    foreignKey: "locationId",
    as: "listings",
  });

  associationsInitialized = true;
}
