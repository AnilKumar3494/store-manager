import React from 'react';
import { Redirect } from 'expo-router';

// The app opens on Production (the user, 2026-12-02).
export default function Home() {
  return <Redirect href={'/production' as any} />;
}
