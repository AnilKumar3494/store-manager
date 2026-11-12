import React from 'react';
import { View } from 'react-native';
import { ApiError } from './api';
import { Banner, Btn, Txt, fmt } from './ui';

/** Shown when the server refuses an issue/dispatch because stock would go negative. */
export function StockBlocked({ error, isAdmin, busy, onOverride, onRequest }: {
  error: unknown; isAdmin: boolean; busy?: boolean; onOverride: () => void; onRequest: () => void;
}) {
  if (!(error instanceof ApiError) || error.data?.code !== 'INSUFFICIENT_STOCK') return null;
  return (
    <Banner tone="bad">
      <Txt bold color="#B3261E">Not enough stock</Txt>
      <Txt color="#B3261E">Available: {fmt(error.data.available, 3)} · Requested: {fmt(error.data.requested, 3)}</Txt>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {isAdmin
          ? <Btn label="Go ahead anyway (override)" kind="danger" small loading={busy} onPress={onOverride} />
          : <Btn label="Request admin override" kind="danger" small loading={busy} onPress={onRequest} />}
      </View>
    </Banner>
  );
}

export const isStockError = (e: unknown) => e instanceof ApiError && e.data?.code === 'INSUFFICIENT_STOCK';
