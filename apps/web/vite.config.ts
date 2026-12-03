import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base + hash routing: the build runs from any static host or folder.
export default defineConfig({ base: './', plugins: [react()] });
