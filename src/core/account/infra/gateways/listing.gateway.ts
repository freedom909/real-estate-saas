// ListingGateway — fetches listing data from the Listing Subgraph via GraphQL
import { injectable } from "tsyringe";
import { GraphQLClient, gql } from "graphql-request";
import { BaseGateway } from "@/infrastructure/utils/baseGateway";

export interface ListingExternalDTO {
  id: string;
  ownerId: string;
  title: string;
  price: number;
  numOfBeds: number;
  numOfCustomers: number;
  numOfRooms: number;
  pictures: { url: string }[];
}

@injectable()
export class ListingGateway extends BaseGateway {
  private client: GraphQLClient;

  constructor() {
    super();
    const endpoint = process.env.LISTING_SUBGRAPH_URL || "http://localhost:4101/graphql";
    const serviceToken = process.env.INTERNAL_SERVICE_TOKEN
    if (!serviceToken) {
      throw new Error("Internal service token not set");
    }
    this.client = new GraphQLClient(endpoint, {
      headers: {
        Authorization: `Bearer ${serviceToken}`, "x-service-token": serviceToken,
      },
    });
  }

  private readonly GET_LISTING_QUERY = gql`
    query GetListingDetails($id: ID!) {
      listing(id: $id) {
        id
        ownerId
        title
        price: pricePerNight
        numOfBeds
        numOfCustomers
        numOfRooms
        pictures { url }
      }
    }
  `;

  private readonly GET_LISTINGS_BY_OWNER_QUERY = gql`
    query GetListingsByOwner($ownerId: ID!) {
      listingsByOwner(ownerId: $ownerId) {
        id
        ownerId
        title
        price: pricePerNight
        numOfBeds
        numOfCustomers
        numOfRooms
        pictures { url }
      }
    }
  `;

  async fetchListingData(listingId: string, retries = 3): Promise<ListingExternalDTO> {
    try {
      const data = await this.client.request<{ listing: ListingExternalDTO }>(
        this.GET_LISTING_QUERY,
        { id: listingId }
      );
      if (!data.listing) {
        throw new Error(`Listing with ID ${listingId} not found`);
      }
      return data.listing;
    } catch (error) {
      if (retries > 0) {
        return this.fetchListingData(listingId, retries - 1);
      }
      throw error;
    }
  }

  async fetchListingsByOwner(ownerId: string, tenantId: string, retries = 3): Promise<ListingExternalDTO[]> {
    try {
      const data = await this.client.request<{ listingsByOwner: ListingExternalDTO[] }>(
        this.GET_LISTINGS_BY_OWNER_QUERY,
        { ownerId },
        {
          "x-gateway-user": JSON.stringify({
            userId: ownerId,
            tenantId,
          }),
          "x-tenant-id": tenantId,
        }
      );
      return data.listingsByOwner || [];
    } catch (error) {
      if (retries > 0) {
        return this.fetchListingsByOwner(ownerId, tenantId, retries - 1);
      }
      throw error;
    }
  }
}
