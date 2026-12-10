<script setup lang="ts">
import ChatCard from './ChatCard.vue'
import FileUploadCard from './FileUploadCard.vue'
import SessionList from './SessionList.vue'
</script>

<template>
  <main class="workspace">
    <session-list />
    <chat-card />
    <file-upload-card class="upload" />
  </main>
</template>

<style scoped>
.workspace {
  box-sizing: border-box;
  height: 100vh;
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr) 320px;
  gap: 12px;
  padding: 12px;
}

.workspace > :deep(.panel),
.workspace > :deep(.card) {
  min-height: 0;
  height: 100%;
  overflow: auto;
}

@media (max-width: 960px) {
  .workspace {
    height: auto;
    min-height: 100vh;
    grid-template-columns: 1fr;
    grid-template-rows: 220px minmax(70vh, auto) auto;
  }

  .upload {
    grid-row: 3;
  }
}
</style>
