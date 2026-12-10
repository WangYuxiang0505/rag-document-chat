<script setup lang="ts">
import { dateZhCN, NConfigProvider, NMessageProvider, zhCN } from 'naive-ui'
import Workspace from './views/Workspace.vue'
</script>

<template>
  <n-config-provider :locale="zhCN" :date-locale="dateZhCN">
    <n-message-provider>
      <workspace />
    </n-message-provider>
  </n-config-provider>
</template>
