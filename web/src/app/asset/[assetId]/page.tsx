import { AssetDetailWorkspace } from "@/features/watchlist/components/asset-detail-workspace";

interface AssetDetailPageProps {
  params: Promise<{ assetId: string }>;
}

export default async function AssetDetailPage({ params }: AssetDetailPageProps) {
  const { assetId } = await params;
  const decodedAssetId = decodeURIComponent(assetId);
  return <AssetDetailWorkspace key={decodedAssetId} assetId={decodedAssetId} />;
}
