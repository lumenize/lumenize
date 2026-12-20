---
title: Vue Vapor
description: What a Nebula app may not write because it is a Vue Vapor app, and what to write instead.
---

# Vue Vapor

Every app Studio builds is a Vue Vapor app. Vapor is Vue's compile mode with no virtual DOM: each component compiles to code that updates the page's own DOM nodes, and the app mounts with `createVaporApp`. The build compiles every `.vue` file this way, so no file says so.

Most Vue code runs unchanged. This page lists only what does not, and what to write instead. The build refuses each construct below, and the refusal names the section of this page that covers it. Fix each refusal and build again.

The build reads every source file in the app, `src/` and any folder beside it, but not `dist/`, `node_modules/` or a folder whose name starts with a dot.

## The Options API

A component written with the Options API, a plain `<script>` block exporting `data()`, `methods` or `mounted()`, throws when Vapor mounts it. Vapor has the Composition API alone.

Write `<script setup lang="ts">` instead, with `ref()`, `computed()`, `watch()` and `onMounted()` imported from `vue`. What `data()` returned becomes a `ref` each, a method becomes a function, and `mounted()` becomes `onMounted(() => …)`.

## v-memo

Vapor compiles `v-memo` and ignores it, so the element updates on every change, as if the directive were not there. Delete it. A Vapor template already updates only the nodes whose values change, which is what `v-memo` was for.

## @vue: lifecycle events

Vapor fires an `@vue:mounted`, `@vue:updated` or `@vue:unmounted` listener on a component, and never on an element, so `<div @vue:mounted="…">` never runs. Put `ref="el"` on the element instead. In `<script setup>`, declare `const el = useTemplateRef('el')` and run the code in `onMounted()`, where `el.value` holds the element.

## getCurrentInstance

`getCurrentInstance()` returns `null` in a Vapor component, so code that reads the instance through it fails. Use what the instance held, each from `vue`: `useAttrs()`, `useSlots()`, `useTemplateRef()`, `defineProps()` and `defineEmits()`. For the effect scope a composable runs in, use `getCurrentScope()`.

## createApp

`createApp` mounts through the virtual-DOM renderer, and throws on a Vapor-compiled component. An app mounts with `createVaporApp(App).mount('#app')`, imported from `vue`, and `src/main.ts` already does. Leave `src/main.ts` as it is.

## Icons

The icons from `lucide-vue-next` are virtual-DOM components, so a Vapor app cannot draw them: each throws when it mounts and leaves no `<svg>`. The package is not installed, so its import also fails the bundle.

The build compiles Lucide's icons into Vapor components instead. Import each icon on its own, by its kebab-case name: `import House from '~icons/lucide/house'`, then `<House class="size-4" />` in the template. A name Lucide does not have, such as `~icons/lucide/hosue`, fails the bundle and names the import. Lucide renamed some icons: `Home` is `house`, and `Loader2` is `loader-circle`.

## A file the check cannot parse

The build reads parsed source, so a file with a syntax error is refused before the bundle, at the line the parser reports. Fix the syntax error, then build again.

## The virtual-DOM renderer in the bundle

After the bundle, the build reads its JavaScript for Vue's virtual-DOM renderer, which a Vapor app never ships. A chunk that holds it is refused, and the build does not land. The renderer gets in by a path the source check cannot see:

- `createApp` imported through a local module that re-exports `vue`, or through a dynamic `import('vue')`. Import every Vue export from `vue` itself.
- A root `postcss.config.*`, or a Tailwind `@plugin` module of the app's own, which runs inside the build. Keep neither.
