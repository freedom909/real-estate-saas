import { gql } from "@apollo/client";

export const UPDATE_LISTING = gql`
  mutation UpdateListing($input: UpdateListingInput!) {
    updateListing(input: $input) {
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
      numOfBathrooms
      numOfRooms
      numOfCustomers
      locationId
      isFeatured
      categories {
        id
        name
      }
    }
  }
`;
