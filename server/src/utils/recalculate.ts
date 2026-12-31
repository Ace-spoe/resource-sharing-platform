export interface RatingAggregateClient {
  rating: {
    aggregate: (args: {
      where: { resourceId: string };
      _avg: { score: true };
      _count: { score: true };
    }) => Promise<{
      _avg: { score: number | null };
      _count: { score: number };
    }>;
  };
  resource: {
    update: (args: {
      where: { id: string };
      data: { avgRating: number; ratingCount: number };
    }) => Promise<unknown>;
  };
}

export async function recalculate(
  tx: RatingAggregateClient,
  resourceId: string
): Promise<void> {
  const { _avg, _count } = await tx.rating.aggregate({
    where: { resourceId },
    _avg: { score: true },
    _count: { score: true },
  });

  await tx.resource.update({
    where: { id: resourceId },
    data: {
      avgRating: _avg.score ?? 0,
      ratingCount: _count.score,
    },
  });
}
