import {readFileSync} from 'node:fs'
const license = readFileSync(new URL('./node_modules/three/LICENSE', import.meta.url),'utf8')
export default {esbuild:{legalComments:'inline'},define:{'process.env.NODE_ENV':'"production"'},build:{rollupOptions:{output:{banner:`/*! three.js\n${license}\n*/`}},lib:{entry:'src/main.tsx',name:'Cloudframe',formats:['iife'],fileName:()=> 'studio.js'}}}