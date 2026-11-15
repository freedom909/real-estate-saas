
import { gql } from "@apollo/client";

export const GET_LISTING = gql`
  query GetListing($id: ID!) {
    listing(id: $id) {
      id
      title
      description
      locationId
      pricePerNight
      pictures {
        id
        listingId
        objectKey
        url
        mimeType
        size
        type
        sortOrder
      }
      numOfBeds
      numOfCustomers
      numOfBathrooms
      numOfRooms
      isFeatured
      status
    }
  }
`;
