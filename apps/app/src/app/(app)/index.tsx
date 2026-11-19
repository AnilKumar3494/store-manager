import React from 'react';
import { Redirect } from 'expo-router';

// No dashboard yet: the app opens on Raw material intake.
export default function Home() {
  return <Redirect href={'/intake' as any} />;
}
