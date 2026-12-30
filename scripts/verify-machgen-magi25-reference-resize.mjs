import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { testRuntime } from './test-runtime.mjs'

const { module: rt, cleanup } = await testRuntime(`
export { fitWithinPixelLimit } from './src/providers/image-upload-prep'
export { needsMachGenMagi25PixelLimit, prepareMachGenMagi25ReferenceImage } from './src/providers/machgen-reference-image'
`)
let dims = [4080, 4080], drawn, encoded, outputType, revoked = 0, canvas
const originalImage = globalThis.Image, originalCreateEl = globalThis.createEl
const revoke = URL.revokeObjectURL
const png = Uint8Array.from([137,80,78,71,13,10,26,10]).buffer
const jpeg = Uint8Array.from([255,216,255,224]).buffer
try {
	assert.deepEqual(rt.fitWithinPixelLimit(4080, 4080, 16000000), { width: 4000, height: 4000 })
	assert.deepEqual(rt.fitWithinPixelLimit(4000, 4000, 16000000), { width: 4000, height: 4000 })
	assert.deepEqual(rt.fitWithinPixelLimit(1920, 1080, 16000000), { width: 1920, height: 1080 })
	for (const [w,h] of [[8000,6000],[6000,8000],[16384,1000],[20000000,1],[1,20000000],[4096,4096]]) {
		const fit=rt.fitWithinPixelLimit(w,h,16000000)
		assert.ok(fit.width*fit.height<=16000000 && fit.width>0 && fit.height>0 && fit.width<=w && fit.height<=h)
	}
	assert.throws(()=>rt.fitWithinPixelLimit(0,4080,16000000))
	assert.equal(rt.needsMachGenMagi25PixelLimit('machgen','magi-2.5','image'),true)
	for(const [p,m,k] of [['machgen','magi-2','image'],['pika','magi-2.5','image'],['machgen','magi-2.5','video'],['machgen','magi-2.5','audio']]) assert.equal(rt.needsMachGenMagi25PixelLimit(p,m,k),false)
	globalThis.Image = class {
		get naturalWidth(){return dims[0]}
		get naturalHeight(){return dims[1]}
		set src(value){queueMicrotask(()=>this.onload?.())}
	}
	URL.revokeObjectURL = (...args)=>{revoked++;revoke(...args)}
	globalThis.createEl = (tag)=>{
		assert.equal(tag,'canvas')
		canvas={width:0,height:0,getContext:()=>({drawImage:(_image,x,y,w,h)=>{drawn=[x,y,w,h]}}),toBlob:(callback,type,quality)=>{encoded=[canvas.width,canvas.height,quality];outputType=type;callback(new Blob([type==='image/jpeg'?jpeg:png],{type}))}}
		return canvas
	}
	const normalized = await rt.prepareMachGenMagi25ReferenceImage(png,'ref.png','image/png')
	assert.deepEqual(drawn,[0,0,4000,4000]); assert.deepEqual(encoded,[4000,4000,undefined])
	assert.equal(normalized.contentType,'image/png'); assert.equal(normalized.fileName,'ref.png')
	assert.equal(canvas.width,0); assert.equal(canvas.height,0); assert.notEqual(normalized.bytes,png)
	const jpg = await rt.prepareMachGenMagi25ReferenceImage(jpeg,'ref.jpeg','image/jpeg')
	assert.equal(jpg.contentType,'image/jpeg'); assert.equal(jpg.fileName,'ref.jpg'); assert.equal(outputType,'image/jpeg'); assert.equal(encoded[2],0.95)
	for (const size of [[4000,4000],[1920,1080]]) {
		dims=size;drawn=null
		const same=await rt.prepareMachGenMagi25ReferenceImage(png,'ref.png','image/png')
		assert.equal(same.bytes,png); assert.equal(drawn,null)
	}
	assert.equal(revoked,4)
	const main=readFileSync('src/main.ts','utf8')
	assert.match(main,/needsMachGenMagi25PixelLimit\(activeProvider, model.id, modality\)[\s\S]{0,140}uploadPreparedRef\(await prepareMachGenMagi25ReferenceImage/)
	assert.match(main,/for \(const path of specialVideoRefs.images\) refImages.push\(await this.prepareReferenceMedia\(activeProvider, model, 'image', path\)\)/)
} finally {
	globalThis.Image=originalImage;globalThis.createEl=originalCreateEl;URL.revokeObjectURL=revoke
	await cleanup()
}
console.log('MachGen MAGI-2.5 reference pixel-limit tests passed.')
