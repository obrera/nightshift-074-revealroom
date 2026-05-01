import {
  address,
  createSolanaRpc,
  getPublicKeyFromAddress,
  signatureBytes,
  verifySignature
} from "@solana/kit";

import type { GalleryAsset } from "../shared/contracts.js";

async function loadMplCoreKitLib() {
  // @ts-ignore vendored library is copied into the Docker build context
  return import("../../vendor/mpl-core-kit-lib/dist/index.mjs");
}

export async function verifyWalletSignature(args: {
  walletAddress: string;
  messageBytes: Uint8Array;
  signatureValue: Uint8Array;
}) {
  const publicKey = await getPublicKeyFromAddress(address(args.walletAddress));
  return verifySignature(publicKey, signatureBytes(args.signatureValue), args.messageBytes);
}

export async function fetchWalletAssets(args: {
  collectionAddress?: string;
  rpcUrl: string;
  walletAddress: string;
}): Promise<GalleryAsset[]> {
  const rpc = createSolanaRpc(args.rpcUrl);
  const { fetchAssetsByOwner, fetchMaybeCollectionV1 } = await loadMplCoreKitLib();
  const assets = (await fetchAssetsByOwner(rpc, address(args.walletAddress))) as any[];

  let allowedCollectionAddress = args.collectionAddress;
  if (allowedCollectionAddress) {
    try {
      const collection = await fetchMaybeCollectionV1(rpc, address(allowedCollectionAddress));
      if (!collection) {
        allowedCollectionAddress = undefined;
      }
    } catch {
      allowedCollectionAddress = undefined;
    }
  }

  return assets
    .map((asset) => normalizeAsset(asset, args.walletAddress))
    .filter((asset): asset is GalleryAsset => Boolean(asset))
    .filter((asset) => {
      if (!allowedCollectionAddress) {
        return true;
      }
      return asset.collectionAddress === allowedCollectionAddress;
    });
}

function normalizeAsset(asset: any, owner: string): GalleryAsset | null {
  const assetAddress =
    asset?.address ?? asset?.publicKey ?? asset?.asset?.address ?? asset?.id ?? undefined;
  if (!assetAddress) {
    return null;
  }

  const collectionAddress =
    asset?.updateAuthority?.address ??
    asset?.updateAuthority ??
    asset?.collection?.address ??
    asset?.asset?.updateAuthority?.address ??
    undefined;
  const pluginSummary = Array.isArray(asset?.plugins)
    ? asset.plugins
        .map((plugin: any) => plugin?.__kind ?? plugin?.type ?? plugin?.kind)
        .filter(Boolean)
    : [];

  return {
    assetAddress: String(assetAddress),
    collectionAddress: collectionAddress ? String(collectionAddress) : undefined,
    imageUrl:
      asset?.json?.image ?? asset?.metadata?.image ?? asset?.content?.files?.[0]?.uri ?? undefined,
    name:
      asset?.name ?? asset?.metadata?.name ?? asset?.json?.name ?? `Asset ${String(assetAddress).slice(0, 6)}`,
    owner,
    pluginSummary
  };
}
