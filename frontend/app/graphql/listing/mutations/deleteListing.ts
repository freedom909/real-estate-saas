//src/app/graphql/listing/mutations/deleteListing.ts
// =========================
// Delete Listing Mutation
// =========================

import { gql } from "@apollo/client";

export const DELETE_LISTING = gql`
  mutation DeleteListing($ListingId: ID!) {
    deleteListing(ListingId: $ListingId) {
      id
    }
  }
`;
