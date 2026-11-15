//src/app/owner/listings/[id]/page.tsx
// =========================
// Owner Listing Page
// =========================


"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "@apollo/client/react";

import { GET_LISTING } from "@/app/graphql/listing/queries/listing";

import {
  PUBLISH_LISTING,
  UNPUBLISH_LISTING,
} from "@/app/graphql/listing/mutations/listing";

import { UPDATE_LISTING } from "@/app/graphql/listing/mutations/updateListing";

import OwnerGuard from "@/app/components/owner/OwnerGuard";
import OwnerLayout from "@/app/components/owner/OwnerLayout";

type Listing = {
  id: string;
  title: string;
  description: string;
  locationId: string;
  pricePerNight: number;
  pictures: {
    id: string;
    objectKey: string;
    url?: string;
    sortOrder: number;
  }[];
  numOfBeds: number;
  numOfCustomers: number;
  numOfBathrooms: number;
  numOfRooms: number;
  isFeatured: boolean;
  status: string;
};

type ListingForm = {
  title: string;
  description: string;
  pricePerNight: string;
  numOfBeds: string;
  numOfCustomers: string;
  numOfBathrooms: string;
  numOfRooms: string;
  isFeatured: boolean;
};

const emptyForm: ListingForm = {
  title: "",
  description: "",
  pricePerNight: "",
  numOfBeds: "",
  numOfCustomers: "",
  numOfBathrooms: "",
  numOfRooms: "",
  isFeatured: false,
};

export default function OwnerListingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <OwnerGuard>
      <OwnerListingDetailContent params={params} />
    </OwnerGuard>
  );
}

function OwnerListingDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ListingForm>(emptyForm);

  const { data, loading, error, refetch } = useQuery<{
    listing: Listing;
  }>(GET_LISTING, {
    variables: { id },
  });

  const [publishListing, { loading: publishing }] = useMutation(
    PUBLISH_LISTING
  );

  const [unpublishListing, { loading: unpublishing }] = useMutation(
    UNPUBLISH_LISTING
  );

  const [updateListing, { loading: updating }] = useMutation(
    UPDATE_LISTING
  );

  const listing = data?.listing;

  useEffect(() => {
    if (!listing) return;

    setForm({
      title: listing.title ?? "",
      description: listing.description ?? "",
      pricePerNight: String(listing.pricePerNight ?? ""),
      numOfBeds: String(listing.numOfBeds ?? ""),
      numOfCustomers: String(listing.numOfCustomers ?? ""),
      numOfBathrooms: String(listing.numOfBathrooms ?? ""),
      numOfRooms: String(listing.numOfRooms ?? ""),
      isFeatured: Boolean(listing.isFeatured),
    });
  }, [listing]);

  const busy = publishing || unpublishing || updating;

  const handlePublish = async () => {
    try {
      await publishListing({ variables: { id } });
      await refetch();
    } catch (err: any) {
      alert(`Publish failed: ${err.message}`);
    }
  };

  const handleUnpublish = async () => {
    try {
      await unpublishListing({ variables: { id } });
      await refetch();
    } catch (err: any) {
      alert(`Unpublish failed: ${err.message}`);
    }
  };

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!form.title.trim()) {
      alert("Please enter a listing title.");
      return;
    }

    const price = Number(form.pricePerNight);

    if (!Number.isFinite(price) || price < 0) {
      alert("Please enter a valid price.");
      return;
    }

    try {
      await updateListing({
        variables: {
          input: {
            id: id,
            title: form.title.trim(),
            description: form.description,
            pricePerNight: price,
            numOfBeds: Number(form.numOfBeds),
            numOfCustomers: Number(form.numOfCustomers),
            numOfBathrooms: Number(form.numOfBathrooms),
            numOfRooms: Number(form.numOfRooms),
            isFeatured: form.isFeatured,
            
          },
        },
      });


      await refetch();
      setEditing(false);
      alert("Listing updated successfully.");
    } catch (err: any) {
      alert(`Update failed: ${err.message}`);
    }
  };

  const updateField = (field: keyof ListingForm, value: string | boolean) => {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  if (loading) {
    return (
      <OwnerLayout>
        <p className="text-gray-500 p-6">Loading listing...</p>
      </OwnerLayout>
    );
  }

  if (error) {
    return (
      <OwnerLayout>
        <p className="text-red-500 p-6">Error: {error.message}</p>
      </OwnerLayout>
    );
  }

  if (!listing) {
    return (
      <OwnerLayout>
        <p className="text-gray-500 p-6">Listing not found.</p>
      </OwnerLayout>
    );
  }

  const canPublish =
    listing.status === "DRAFT" ||
    listing.status === "UNPUBLISHED";

  const canUnpublish = listing.status === "PUBLISHED";

  const inputClass =
    "w-full border border-gray-300 rounded-lg px-3 py-2 mt-1 focus:outline-none focus:ring-2 focus:ring-blue-500";

  return (
    <OwnerLayout>
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold">
              Listing Details
            </h1>
            <p className="text-gray-500 mt-1">
              {listing.title}
            </p>
          </div>

          <button
            type="button"
            onClick={() => router.push("/owner/listings")}
            className="text-gray-600 hover:text-black"
          >
            ← Back to listings
          </button>
        </div>

        <div className="bg-white rounded-xl shadow-sm p-6 space-y-6">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="text-sm text-gray-500">Current status</p>
              <p className="text-lg font-semibold mt-1">
                {listing.status}
              </p>
            </div>

            <div className="flex gap-2 flex-wrap">
              {!editing && (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="bg-blue-600 text-white px-5 py-2 rounded-lg hover:bg-blue-700"
                >
                  Edit Listing
                </button>
              )}

              {canPublish && (
                <button
                  type="button"
                  onClick={handlePublish}
                  disabled={busy}
                  className="bg-green-600 text-white px-5 py-2 rounded-lg hover:bg-green-700 disabled:opacity-50"
                >
                  {publishing ? "Publishing..." : "Publish"}
                </button>
              )}

              {canUnpublish && (
                <button
                  type="button"
                  onClick={handleUnpublish}
                  disabled={busy}
                  className="bg-orange-600 text-white px-5 py-2 rounded-lg hover:bg-orange-700 disabled:opacity-50"
                >
                  {unpublishing ? "Unpublishing..." : "Unpublish"}
                </button>
              )}
            </div>
          </div>

          <hr />

          {editing ? (
            <form onSubmit={handleSave} className="space-y-5">
              <h2 className="text-xl font-semibold">Edit Listing</h2>

              <div>
                <label className="block text-sm font-medium">
                  Title
                </label>
                <input
                  className={inputClass}
                  value={form.title}
                  onChange={(e) => updateField("title", e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium">
                  Description
                </label>
                <textarea
                  className={inputClass}
                  rows={5}
                  value={form.description}
                  onChange={(e) => updateField("description", e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium">
                    Price per night (JPY)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    className={inputClass}
                    value={form.pricePerNight}
                    onChange={(e) =>
                      updateField("pricePerNight", e.target.value)
                    }
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium">
                    Beds
                  </label>
                  <input
                    type="number"
                    min="0"
                    className={inputClass}
                    value={form.numOfBeds}
                    onChange={(e) =>
                      updateField("numOfBeds", e.target.value)
                    }
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium">
                    Maximum Guests
                  </label>
                  <input
                    type="number"
                    min="0"
                    className={inputClass}
                    value={form.numOfCustomers}
                    onChange={(e) =>
                      updateField("numOfCustomers", e.target.value)
                    }
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium">
                    Bathrooms
                  </label>
                  <input
                    type="number"
                    min="0"
                    className={inputClass}
                    value={form.numOfBathrooms}
                    onChange={(e) =>
                      updateField("numOfBathrooms", e.target.value)
                    }
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium">
                    Rooms
                  </label>
                  <input
                    type="number"
                    min="0"
                    className={inputClass}
                    value={form.numOfRooms}
                    onChange={(e) =>
                      updateField("numOfRooms", e.target.value)
                    }
                  />
                </div>
              </div>

              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.isFeatured}
                  onChange={(e) =>
                    updateField("isFeatured", e.target.checked)
                  }
                />
                <span className="text-sm font-medium">
                  Featured Listing
                </span>
              </label>

              <div className="flex gap-3 pt-3">
                <button
                  type="submit"
                  disabled={busy}
                  className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  {updating ? "Saving..." : "Save Changes"}
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setForm({
                      title: listing.title ?? "",
                      description: listing.description ?? "",
                      pricePerNight: String(listing.pricePerNight ?? ""),
                      numOfBeds: String(listing.numOfBeds ?? ""),
                      numOfCustomers: String(listing.numOfCustomers ?? ""),
                      numOfBathrooms: String(listing.numOfBathrooms ?? ""),
                      numOfRooms: String(listing.numOfRooms ?? ""),
                      isFeatured: Boolean(listing.isFeatured),
                    });
                    setEditing(false);
                  }}
                  className="border border-gray-300 px-6 py-2 rounded-lg hover:bg-gray-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              <div>
                <h2 className="font-semibold mb-3">Description</h2>
                <p className="text-gray-700 whitespace-pre-wrap">
                  {listing.description || "-"}
                </p>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <p className="text-sm text-gray-500">Price per night</p>
                  <p className="font-semibold">
                    ¥{listing.pricePerNight?.toLocaleString()}
                  </p>
                </div>

                <div>
                  <p className="text-sm text-gray-500">Beds</p>
                  <p className="font-semibold">{listing.numOfBeds}</p>
                </div>

                <div>
                  <p className="text-sm text-gray-500">Guests</p>
                  <p className="font-semibold">{listing.numOfCustomers}</p>
                </div>

                <div>
                  <p className="text-sm text-gray-500">Bathrooms</p>
                  <p className="font-semibold">{listing.numOfBathrooms}</p>
                </div>

                <div>
                  <p className="text-sm text-gray-500">Rooms</p>
                  <p className="font-semibold">{listing.numOfRooms}</p>
                </div>

                <div>
                  <p className="text-sm text-gray-500">Featured</p>
                  <p className="font-semibold">
                    {listing.isFeatured ? "Yes" : "No"}
                  </p>
                </div>
              </div>
            </>
          )}

          <div>
            <h2 className="font-semibold mb-3">Images</h2>

            {listing.pictures?.length ? (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                {listing.pictures.map((picture) => (
                  <img
                    key={picture.id}
                    src={picture.url || picture.objectKey}
                    alt={listing.title}
                    className="w-full h-40 object-cover rounded-lg border"
                  />
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-400">
                No images available.
              </p>
            )}
          </div>
        </div>
      </div>
    </OwnerLayout>
  );
}
