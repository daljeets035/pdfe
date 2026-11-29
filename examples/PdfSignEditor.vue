<!-- Vue 3 wrapper.  npm i pdfjs-dist pdf-lib ; copy editor.js + editor.css into src/pdf-sign/ -->
<template><div ref="host" :style="{ height }" /></template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import * as pdfjsLib from 'pdfjs-dist';
import * as PDFLib from 'pdf-lib';
import '../pdf-sign/editor.css';
import '../pdf-sign/editor.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

const props = defineProps({ file: [String, Object], fileName: String, user: Object, template: Object, height: { type: String, default: '100vh' } });
const emit = defineEmits(['complete', 'template-save']);
const host = ref(null);
let editor;

onMounted(() => {
  editor = window.PDFSignEditor.mount(host.value, {
    pdfjsLib, PDFLib, userName: props.user?.name, userEmail: props.user?.email,
    onComplete: r => emit('complete', r), onTemplateSave: t => emit('template-save', t),
  });
  if (props.file) load();
});
const load = async () => { await editor.loadPdf(props.file, props.fileName); if (props.template) editor.applyTemplate(props.template); };
watch(() => props.file, load);
onBeforeUnmount(() => editor?.destroy());
</script>
