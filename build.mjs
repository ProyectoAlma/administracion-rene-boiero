import { build } from 'esbuild'
import { mkdir, copyFile, cp } from 'node:fs/promises'
await mkdir('dist', { recursive: true })
await build({ entryPoints: ['src/cliente.js'], bundle: true, format: 'iife', target: 'es2022', outfile: 'dist/cliente.js', alias: process.env.IDENTIDAD_PRUEBA ? { '@netlify/identity': process.env.IDENTIDAD_PRUEBA } : {} })
await copyFile('src/app.html', 'dist/index.html')
await cp('src/iconos', 'dist', { recursive: true })
// Dirección para compartir (/entrar): misma app, sin vistas previas viejas guardadas en WhatsApp.
await copyFile('src/app.html', 'dist/entrar.html')
