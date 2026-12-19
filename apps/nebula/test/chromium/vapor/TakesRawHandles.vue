<script setup lang="ts">
// Takes a query handle and a resource handle from the Client in setup, and disposes neither.
import { rawHandle } from './raw-handle-state';
rawHandle.client.resources.subscribeCurrent(rawHandle.query);
rawHandle.client.resources.subscribe('todo', rawHandle.todoId);
</script>

<template><p data-testid="takes-raw-handles">raw</p></template>
