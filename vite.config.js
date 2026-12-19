import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Split large, rarely-changing vendor libraries out of the entry chunk so app
// updates don't invalidate them and no single chunk exceeds Vite's 500 kB budget.
const vendorGroups = [
  { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
  { name: 'vendor-supabase', test: /node_modules[\\/]@supabase[\\/]/, priority: 20 },
  { name: 'vendor-capacitor', test: /node_modules[\\/]@capacitor[\\/]/, priority: 10 }
];

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: vendorGroups }
      }
    }
  }
});
