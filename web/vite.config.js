import { defineConfig } from 'vite';
import wgslVitePlugin from '@vgpu/wgsl/loader-vite';

export default defineConfig({
    plugins: [wgslVitePlugin({ minify: true })],
    build: {
        target: 'es2022'
    }
});
