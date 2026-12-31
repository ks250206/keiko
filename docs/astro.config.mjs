import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
import shiki from './src/grammar.mjs'

export default defineConfig({
  site: 'https://ks250206.github.io',
  base: process.env.SHIKI_BASE || '/',
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: 'Keiko',
      description: 'Shiki でブラウザ操作と期待値を記述し Playwright と Chromium で検証する E2E テストライブラリ Keiko（稽古）の公式ガイド',
      locales: { root: { label: '日本語', lang: 'ja' } },
      favicon: '/mark.svg',
      logo: { src: './public/mark.svg', alt: '' },
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/ks250206/keiko' }],
      customCss: ['./src/styles/theme.css'],
      expressiveCode: { shiki: { langs: [shiki] } },
      sidebar: [
        { label: 'ガイド', items: ['guide/start', 'guide/scenarios', 'guide/driver-and-ci'] },
        { label: 'リファレンス', items: ['reference/api'] },
      ],
    }),
  ],
})
