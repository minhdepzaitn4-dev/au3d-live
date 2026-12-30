import*as A from"three";import*as U from"three/addons/utils/SkeletonUtils.js";const K=new A.TextureLoader,b=new Map;function T(l){if(!l)return null;if(b.has(l))return b.get(l);const n=K.load(l,r=>{r.userData.__loaded=!0,r.needsUpdate=!0});return n.colorSpace=A.SRGBColorSpace,n.flipY=!1,n.anisotropy=4,n.userData.__loaded=!1,b.set(l,n),n}function X(l,n){const r=l.customProgramCacheKey,h=l.onBeforeCompile;l.customProgramCacheKey=()=>(typeof r=="function"?r.call(l):"std")+"_aufaceblink_v3",l.onBeforeCompile=(e,i)=>{typeof h=="function"&&h(e,i),e.uniforms.uFaceBlinkL=n.uFaceBlinkL,e.uniforms.uFaceBlinkR=n.uFaceBlinkR,e.uniforms.uFaceSmile=n.uFaceSmile,e.uniforms.uFaceBaby=n.uFaceBaby,e.fragmentShader.includes("#include <map_fragment>")&&(e.fragmentShader=`uniform float uFaceBlinkL;
uniform float uFaceBlinkR;
uniform float uFaceSmile;
uniform float uFaceBaby;
`+e.fragmentShader.replace("#include <map_fragment>",`#include <map_fragment>
          #ifdef USE_MAP
          {
            float auBMax = max(uFaceBlinkL, uFaceBlinkR);
            if (auBMax > 0.004) {
              vec2 fuv = vMapUv;
              bool isLeft = fuv.x < 0.5;
              float b = isLeft ? uFaceBlinkL : uFaceBlinkR;
              float cx = isLeft ? 0.352 : 0.648;
              float rx = 0.128;
              float dx = (fuv.x - cx) / rx;
              float yTop = 0.350;
              float yBot = mix(0.532, 0.540, uFaceBaby);
              if (b > 0.004 && abs(dx) < 1.0 && fuv.y > (yTop - 0.014) && fuv.y < (yBot + 0.016)) {
                float dx2 = dx * dx;
                float arch = clamp(1.0 - dx2, 0.0, 1.0);
                float topC = yTop + 0.015 * dx2;
                // Relaxed natural closed-eye curve (gentle downward dip like ff_c260) vs happy smiling ^ crescent!
                float closeBlink = 0.486 - 0.018 * dx2;
                float closeSmile = 0.450 + 0.026 * dx2;
                float closeC = mix(closeBlink, closeSmile, uFaceSmile);
                float lidUpper = mix(topC, closeC + 0.003, b);
                // Lower lid rises smoothly and overlaps closeC by 0.005 at b=1.0 -> ZERO iris peek-through!
                float lowerProg = mix(pow(b, 1.25), b, uFaceSmile);
                float lidLower = mix(yBot, closeC - 0.005, lowerProg);

                // Sample true skin tone from nose bridge + forehead + cheek directly below eye
                vec3 skinTop = texture2D(map, vec2(fuv.x, 0.252)).rgb;
                vec3 skinMid = texture2D(map, vec2(0.50, 0.435)).rgb;
                vec3 skinLow = texture2D(map, vec2(fuv.x, 0.548)).rgb;
                float vGrad = clamp((fuv.y - topC) / max(0.02, yBot - topC), 0.0, 1.0);
                vec3 baseSkin = mix(mix(skinMid, skinTop, 0.32), skinLow, vGrad * 0.48);
                // Soft dimensional eyelid shading & gentle double-lid shadow right above the lash line
                float lidShade = 1.0 - 0.075 * smoothstep(topC, lidUpper + 0.006, fuv.y);
                vec3 lidCol = baseSkin * lidShade;

                // Crisp natural curved closed-eyelash stroke right along lidUpper!
                float dLash = abs(fuv.y - lidUpper);
                float lashHalf = (0.0065 + 0.0042 * arch) * smoothstep(0.08, 0.35, b);
                float lashMask = smoothstep(lashHalf, lashHalf * 0.22, dLash) * smoothstep(0.0, 0.22, arch);
                vec3 lashCol = baseSkin * vec3(0.09, 0.055, 0.065);

                float upperCover = smoothstep(topC - 0.008, topC + 0.010, fuv.y) * smoothstep(lidUpper + 0.007, lidUpper - 0.003, fuv.y);
                float lowerCover = smoothstep(lidLower - 0.006, lidLower + 0.005, fuv.y) * smoothstep(yBot + 0.008, yBot - 0.012, fuv.y);
                float cornerFade = smoothstep(0.0, 0.16, arch);
                float cover = clamp(max(upperCover, lowerCover), 0.0, 1.0) * cornerFade * smoothstep(0.02, 0.14, b);
                float lashFinal = lashMask * 0.94 * smoothstep(0.12, 0.38, b);
                vec3 finalEye = mix(lidCol, lashCol, lashFinal);
                diffuseColor.rgb = mix(diffuseColor.rgb, finalEye, max(cover, lashFinal));
              }
            }
          }
          #endif`))},l.needsUpdate=!0}function I(l,n=null,r=null,h=!1){if(!l)return null;const e={uFaceBlinkL:{value:0},uFaceBlinkR:{value:0},uFaceSmile:{value:0},uFaceBaby:{value:h?1:0}},i=[],k=[];l.traverse(a=>{if(!(a.isMesh||a.isSkinnedMesh)||!a.material)return;const c=Array.isArray(a.material),M=c?a.material:[a.material];let d=!1;const y=M.map(S=>{if(!S||!S.map)return S;const R=(S.name||"").toLowerCase(),D=/^(p_)?[fm]f_/.test(R)||R.includes("face"),_=S.clone();S.userData?.__auRimPatched&&(_.userData={...S.userData},_.onBeforeCompile=S.onBeforeCompile,_.customProgramCacheKey=S.customProgramCacheKey),d=!0;const P={mat:_,baseMap:_.map};return k.push(P),D&&i.push(P),_});d&&(a.material=c?y:y[0])});const t=i.length?i:k.length?[k[0]]:[];if(!t.length)return null;for(const a of t)X(a.mat,e);const s={};if(n?.frames&&typeof n.frames=="object"&&typeof r=="function")for(const[a,c]of Object.entries(n.frames))s[a]=T(r(a,c));const v=Array.isArray(n?.seq)&&n.seq.length>=2?n.seq:null;let o="base",f=0,u=0,p="open",m=1+Math.random()*2.8,x=!1,g=0,B=0,W="winkR",C=0,L="auto";function w(a,c){const M=c&&c.userData?.__loaded?c:null,d=M?a:"base";if(o!==d){o=d;for(const y of t){const S=M||y.baseMap;y.mat.map!==S&&(y.mat.map=S,y.mat.emissiveMap&&(y.mat.emissiveMap=S),y.mat.needsUpdate=!0)}}}function F(){return o!=="base"?o:e.uFaceBlinkL.value>.72&&e.uFaceBlinkR.value>.72?e.uFaceSmile.value>.5?"smile":"b":e.uFaceBlinkL.value>.72||e.uFaceBlinkR.value>.72?"w":"base"}return{hasVipSeq:!!v,setHappy(a=2.4){if(B<=.1){const c=Math.random();W=c<.45?"winkR":c<.75?"winkL":"smile"}B=Math.max(B,a)},forceState(a="auto"){L=a,a==="b"?(w("base",null),e.uFaceBlinkL.value=1,e.uFaceBlinkR.value=1,e.uFaceSmile.value=0):a==="w"?(w("base",null),e.uFaceBlinkL.value=0,e.uFaceBlinkR.value=1,e.uFaceSmile.value=1):a==="smile"?(w("base",null),e.uFaceBlinkL.value=1,e.uFaceBlinkR.value=1,e.uFaceSmile.value=1):a&&s[a]?(e.uFaceBlinkL.value=0,e.uFaceBlinkR.value=0,e.uFaceSmile.value=0,w(a,s[a])):a==="base"&&(w("base",null),e.uFaceBlinkL.value=0,e.uFaceBlinkR.value=0,e.uFaceSmile.value=0)},getState(){return F()},update(a){if(L!=="auto"){s[L]&&w(L,s[L]);return}if(v){u+=a*1e3;const d=v[f][1]||300;u>=d&&(u-=d,f=(f+1)%v.length);const y=v[f][0];if(y!=="base"&&s[y]?.userData?.__loaded){w(y,s[y]),e.uFaceBlinkL.value=0,e.uFaceBlinkR.value=0,e.uFaceSmile.value=0;return}w("base",null),e.uFaceBlinkL.value=0,e.uFaceBlinkR.value=0,e.uFaceSmile.value=0;return}B>0?(B=Math.max(0,B-a),C=Math.min(1,C+a*7.5)):C=Math.max(0,C-a*5.5),p==="open"?(g=0,m-=a,m<=0&&(p="closing",x=Math.random()<.18)):p==="closing"?(g=Math.min(1,g+a/.062),g>=1&&(p="hold",m=.042+Math.random()*.025)):p==="hold"?(g=1,m-=a,m<=0&&(p="opening")):p==="opening"?(g=Math.max(0,g-a/.082),g<=0&&(x?(x=!1,p="gap",m=.11):(p="open",m=2.2+Math.random()*2.9))):p==="gap"&&(g=0,m-=a,m<=0&&(p="closing"));const c=g*g*(3-2*g),M=C*C*(3-2*C);if(M>.01&&c<.15)if(e.uFaceSmile.value=M,W==="winkR")e.uFaceBlinkL.value=c,e.uFaceBlinkR.value=Math.max(c,M);else if(W==="winkL")e.uFaceBlinkL.value=Math.max(c,M),e.uFaceBlinkR.value=c;else{const d=M*.92;e.uFaceBlinkL.value=Math.max(c,d),e.uFaceBlinkR.value=Math.max(c,d)}else e.uFaceSmile.value=0,e.uFaceBlinkL.value=c,e.uFaceBlinkR.value=c}}}function E(l,n){if(!l||!n)return null;const r=n.Bip01_Spine1||n["Bip01 Spine1"]||n.Bip01_Spine||n["Bip01 Spine"]||n.Bip01;if(!r)return null;l.updateMatrixWorld(!0);const h=new A.Matrix4().copy(l.matrixWorld).invert();return new A.Matrix4().multiplyMatrices(h,r.matrixWorld).invert()}function z(l,n,r,h=null,e=!1){if(!l||!l.animations||!l.animations.length)return null;const i=r.Bip01_Spine1||r["Bip01 Spine1"]||r.Bip01_Spine||r["Bip01 Spine"]||r.Bip01;if(!i)return null;let k=h?h.clone():null;if(k||(k=E(n,r)),!k)return null;const t=new A.Group;t.name="NativeAnimatedWingHolder",t.matrixAutoUpdate=!1,t.matrix.identity();const s=U.clone(l.scene);s.traverse(F=>{(F.isMesh||F.isSkinnedMesh)&&(F.frustumCulled=!1)}),s.updateMatrixWorld(!0);const v=new A.Box3().setFromObject(s),o=v.isEmpty()?0:v.max.x-v.min.x,f=v.isEmpty()?1.2:v.max.y;let u=!1,p=0;f<.55&&(u=!0,o<.25&&f<.22?(p=e?1.08:1.72,s.position.set(0,p,.01)):(p=e?.72:1.2,s.position.set(e?.34:.48,p,-.06),s.traverse(a=>{if((a.isMesh||a.isSkinnedMesh)&&a.material){const M=(Array.isArray(a.material)?a.material:[a.material]).map(d=>{if(!d||!d.transparent)return d;const y=d.clone();return y.alphaTest=.42,y.depthWrite=!0,y.transparent=!1,y.needsUpdate=!0,y});a.material=Array.isArray(a.material)?M:M[0]}}))),t.add(s);const m=new A.AnimationMixer(s),x=l.animations[0];let g=x;const B=s.getObjectByName("Bip01");if(!u&&B&&B.position.length()>.25){const F=B.position.clone();g=x.clone();for(const a of g.tracks)if(a.name==="Bip01.position"||a.name.endsWith("/Bip01.position")){const c=a.values;if(c.length>=3&&Math.hypot(c[0],c[1],c[2])<.18){const M=c.slice();for(let d=0;d<M.length;d+=3)M[d]+=F.x,M[d+1]+=F.y,M[d+2]+=F.z;a.values=M}}}const W=m.clipAction(g);W.setLoop(A.LoopRepeat,1/0),W.play();const C=new A.Matrix4,L=new A.Matrix4;let w=Math.random()*6.28;return{group:t,mixer:m,action:W,isFloatingMini:u,update(F,a=1){m.update(F*a),u&&(w+=F*2.6,s.position.y=p+Math.sin(w)*.04),n.updateMatrixWorld(!1),i.updateWorldMatrix(!0,!1),C.copy(n.matrixWorld).invert(),L.multiplyMatrices(C,i.matrixWorld),t.matrix.multiplyMatrices(L,k),t.matrixWorldNeedsUpdate=!0},dispose(){m.stopAllAction(),m.uncacheRoot(s)}}}function q(l,n=!1){if(!l)return null;l.updateMatrixWorld(!0);const r=new A.Box3().setFromObject(l);if(r.isEmpty())return null;const h=r.max.x-r.min.x;if(h<(n?.36:.68))return null;const i={uWingPhase:{value:Math.random()*Math.PI*2},uWingAmp:{value:.22},uWingPivotX:{value:n?.055:.095},uWingSpan:{value:Math.max(.28,h*.5)}};let k=!1;return l.traverse(t=>{if(!(t.isMesh||t.isSkinnedMesh)||!t.material)return;const s=Array.isArray(t.material),o=(s?t.material:[t.material]).map(f=>{if(!f)return f;const u=f.clone();f.userData&&(u.userData={...f.userData});const p=f.customProgramCacheKey,m=f.onBeforeCompile;return u.customProgramCacheKey=()=>(typeof p=="function"?p.call(u):"std")+"_auwingflap_v1",u.onBeforeCompile=(x,g)=>{typeof m=="function"&&m(x,g),x.uniforms.uWingPhase=i.uWingPhase,x.uniforms.uWingAmp=i.uWingAmp,x.uniforms.uWingPivotX=i.uWingPivotX,x.uniforms.uWingSpan=i.uWingSpan,x.vertexShader.includes("#include <begin_vertex>")&&(x.vertexShader=`uniform float uWingPhase;
uniform float uWingAmp;
uniform float uWingPivotX;
uniform float uWingSpan;
`+x.vertexShader.replace("#include <begin_vertex>",`#include <begin_vertex>
              {
                float wAbsX = abs(transformed.x);
                if (wAbsX > uWingPivotX) {
                  float wSide = transformed.x >= 0.0 ? 1.0 : -1.0;
                  float wT = clamp((wAbsX - uWingPivotX) / uWingSpan, 0.0, 1.0);
                  float wAng = sin(uWingPhase - wT * 0.65) * uWingAmp * (0.28 + 0.72 * wT);
                  float dx = wAbsX - uWingPivotX;
                  float dz = transformed.z + 0.06;
                  float cA = cos(wAng);
                  float sA = sin(wAng);
                  float rx = dx * cA - dz * sA;
                  float rz = dx * sA + dz * cA;
                  transformed.x = wSide * (uWingPivotX + rx);
                  transformed.z = rz - 0.06;
                  transformed.y += sin(uWingPhase - wT * 0.5) * (uWingAmp * 0.065) * wT;
                }
              }`))},u.needsUpdate=!0,k=!0,u});t.material=s?o:o[0]}),k?{uniforms:i,update(t,s=120,v=.25){const o=Math.max(80,Math.min(165,s||120))/60*Math.PI*.85;i.uWingPhase.value+=t*o,i.uWingAmp.value=.19+Math.min(.16,v*.16)}}:null}function H(l,n,r,h){let e=null;if(n&&n.animations&&n.animations.length){e=new A.AnimationMixer(l);for(const t of n.animations){const s=e.clipAction(t);s.setLoop(A.LoopRepeat,1/0),s.play()}}const i=[];if(r&&typeof r=="object"&&l.traverse(t=>{if(!(t.isMesh||t.isSkinnedMesh)||!t.material)return;const s=Array.isArray(t.material),v=s?t.material:[t.material];let o=!1;const f=v.map(u=>{if(!u||!u.name)return u;const p=u.name.toLowerCase(),m=r[p];if(!Array.isArray(m)||m.length<2)return u;const x=u.clone();o=!0;const g=m.map(B=>B==="base"?x.map:T(h(B)));return i.push({mat:x,texs:g,cur:0}),x});o&&(t.material=s?f:f[0])}),!e&&!i.length)return null;let k=0;return{mixer:e,slotCount:i.length,update(t,s=6.5){if(e&&e.update(t),i.length){k+=t*s;const v=Math.floor(k);for(const o of i){const f=v%o.texs.length;if(f!==o.cur){const u=o.texs[f];u&&(u===o.texs[0]||u.userData?.__loaded)&&(o.cur=f,o.mat.map=u,o.mat.emissiveMap&&(o.mat.emissiveMap=u),o.mat.needsUpdate=!0)}}}},dispose(){e&&(e.stopAllAction(),e.uncacheRoot(l))}}}function V(l,n){if(!l||!n)return[];const r=[];return l.traverse(h=>{if(!(h.isMesh||h.isSkinnedMesh)||!h.material)return;const e=Array.isArray(h.material)?h.material:[h.material];for(const i of e){if(!i||!i.name||i.userData?.__auMatFxApplied)continue;const k=i.name.toLowerCase(),t=n[k];if(!t)continue;i.userData={...i.userData||{},__auMatFxApplied:!0};const s=t.gloss||0,v=t.shin||0;if(typeof i.roughness=="number"&&(s>.25||v>12)){const o=Math.min(1,s*.75+v/100*.35);i.roughness=Math.max(.28,.88-o*.52),i.metalness=Math.min(.28,o*.22)}Array.isArray(t.em)&&i.emissive&&Math.max(t.em[0],t.em[1],t.em[2])>=.14&&(i.emissive.setRGB(Math.max(i.emissive.r,t.em[0]*.52),Math.max(i.emissive.g,t.em[1]*.52),Math.max(i.emissive.b,t.em[2]*.52)),i.emissiveIntensity=1,r.push({mat:i,base:.92,amp:.22,phase:Math.random()*6.28})),i.needsUpdate=!0}}),r}export{V as applyMatFxToGroup,q as attachProceduralWingFlap,E as captureBindSpineInv,H as createExtraAnimController,I as createFaceExpressionCtrl,z as createNativeWingController,T as loadGlbFxTexture};
