<script setup lang="ts">
/**
 * The avatar menu: the way out of a page. Home, the person's email addresses, and log out are on
 * every one. Studio adds its own entries through the slot, and shows the person's picture; a page
 * on the platform host holds no token to read a Profile with, so it shows the plain icon.
 *
 * The page a Star's host serves with no app to show holds the same three links as plain HTML
 * (`apps/nebula/src/serve.ts`), since that page runs no script.
 */
import { ref } from 'vue';
import User from '~icons/lucide/user';
import Home from '~icons/lucide/home';
import Mail from '~icons/lucide/mail';
import LogOut from '~icons/lucide/log-out';
import { homeUrl, platformUrl } from './view-state';

defineProps<{ picture?: string; name?: string }>();
const emit = defineEmits<{ logout: [] }>();

const open = ref(false);
</script>

<template>
  <div class="relative" data-testid="account-menu">
    <button class="btn btn-sm btn-ghost gap-2" title="Account" @click="open = !open">
      <img v-if="picture" :src="picture" :alt="name ?? ''" :title="name" class="size-7 rounded-full object-cover" data-testid="account-picture" />
      <span v-else class="inline-flex items-center justify-center size-7 rounded-full bg-primary text-primary-content"><User class="size-4" /></span>
    </button>
    <!-- Choosing any entry closes the menu. -->
    <div v-if="open" class="absolute right-0 top-10 z-20 w-60 p-1 rounded-box border border-base-300 bg-base-200 shadow-lg flex flex-col" @click="open = false">
      <a class="btn btn-sm btn-ghost justify-start" :href="homeUrl()" data-testid="menu-home"><Home class="size-4" /> Home</a>
      <slot />
      <a class="btn btn-sm btn-ghost justify-start" :href="platformUrl('/auth/emails')" data-testid="menu-emails"><Mail class="size-4" /> Email addresses</a>
      <div class="divider my-0"></div>
      <!-- One logout: it ends every session this browser holds, on the platform host's logout
           page, which also offers ending them on every device. -->
      <button class="btn btn-sm btn-ghost justify-start" data-testid="menu-logout" @click="emit('logout')"><LogOut class="size-4" /> Log out</button>
    </div>
  </div>
</template>
