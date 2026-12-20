<script setup lang="ts">
import { useId } from 'vue'
const uid = 'dsd-' + useId()
</script>
<template>
  <svg class="sky" viewBox="0 0 300 138" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient :id="uid" x2="0" y2="1">
        <stop stop-color="#101935" />
        <stop offset=".38" stop-color="#315499" />
        <stop offset=".67" stop-color="#8bb4ea" />
        <stop offset="1" stop-color="#264570" />
      </linearGradient>
      <linearGradient :id="uid + 'm'" x2=".3" y2="1">
        <stop stop-color="#f7fcff" />
        <stop offset="1" stop-color="#b9d8ff" />
      </linearGradient>
      <path :id="uid + 'p'" d="M0 0l-2 9h1l-3 6h2l-4 7h3l-5 8h6l1 5h2l1-5h6l-5-8h3l-4-7h2l-3-6h1Z" />
    </defs>
    <path :fill="'url(#' + uid + ')'" d="M0 0h300v138H0z" />
    <circle
      v-for="i in 74"
      :key="i"
      :cx="(i * 109) % 301"
      :cy="(i * i * 113) % 71"
      :r="0.35 + (i % 5) * 0.1"
      fill="#fff"
      :opacity="0.3 + (i % 7) * 0.1"
    />
    <path
      fill="#fff"
      d="M65 20l1 3 3 1-3 1-1 3-1-3-3-1 3-1zM244 32l1 2 2 1-2 1-1 2-1-2-2-1 2-1zM100 48l32-16-29 16z"
      opacity=".8"
    />
    <circle cx="196" cy="57" r="36" fill="#b6daff" opacity=".14" />
    <circle cx="196" cy="57" r="26" :fill="'url(#' + uid + 'm)'" />
    <path
      fill="#d4ecff"
      opacity=".47"
      d="M118 66l27-3 6-2 24 2 29 3zM214 50l38-5 18 2 30-2v4zM0 42l49 4 24 4H0zM62 65l46-3 18 3z"
    />
    <path
      fill="#567fb6"
      d="M0 83l42-30 27 19 14-7 32 19 25-11 13 5 9-4 14 5 10-4 9 2 36-22 11 8 8-1 26 21 24-11v66H0Z"
    />
    <path
      fill="#335387"
      d="M0 54l30 17 20-10 15 13 11 2 16 15 12-6 7 3 15-6 27 13 28-8 11 1 43-21 25-11 9 7 31-20v95H0Z"
    />
    <path fill="#203861" d="M0 68l24 12 4-2 46 20 24-2 43 12 68-13 13-9 10 3 30-16 12-1 26-10v76H0Z" />
    <path fill="#142445" d="M0 64l75 46 63 13 65-10 39-16 28-8 30-12v61H0Z" />
    <g v-for="side in [0, 1]" :key="side" :transform="side ? 'translate(300 7) scale(-1 1)' : ''" fill="#0e1a31">
      <use
        v-for="i in 34"
        :key="i"
        :href="'#' + uid + 'p'"
        :transform="'translate(' + i * 3 + ' ' + (46 + i * 2 + ((i * 31) % 19)) + ') scale(' + (1.75 - i * 0.04) + ')'"
      />
    </g>
    <path fill="#0d1523" d="M0 89l49 19 48 11 47 5 18-3 29-8 45-6 64-15v46H0Z" />
  </svg>
</template>
