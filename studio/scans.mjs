import * as T from 'three'

// Project each of the three ellipsoid axes through the camera Jacobian.
// Diagonalising the resulting 2 x 2 covariance gives a screen-space quad
// at three standard deviations. No file-provided shader runs here.
const vertexShader = /* glsl */ `
  attribute float order;
  uniform sampler2D samples;
  uniform vec2 viewport;
  varying vec2 distanceFromCentre;
  varying vec4 tint;

  vec3 rotateAxis(vec4 q, vec3 v){
    return v+2.0*cross(q.xyz,cross(q.xyz,v)+q.w*v);
  }
  vec2 differential(vec4 p, vec3 axis) {
    vec4 a = projectionMatrix * vec4(mat3(modelViewMatrix)*axis,0.0);
    return 0.5 * viewport * (a.xy*p.w-p.xy*a.w)/(p.w*p.w);
  }
  void main(){
    int id=int(order);
    ivec2 at=ivec2(4*(id%256),id/256);
    vec4 centre=texelFetch(samples,at,0);
    vec4 p=projectionMatrix*modelViewMatrix*vec4(centre.xyz,1.);
    if(p.w<=.01||p.z< -p.w||p.z>p.w||centre.w<.003){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    vec3 size=texelFetch(samples,at+ivec2(1,0),0).xyz;
    vec4 q=texelFetch(samples,at+ivec2(2,0),0);
    tint=vec4(texelFetch(samples,at+ivec2(3,0),0).xyz,centre.w);
    vec2 x=differential(p,rotateAxis(q,vec3(size.x,0.,0.)));
    vec2 y=differential(p,rotateAxis(q,vec3(0.,size.y,0.)));
    vec2 z=differential(p,rotateAxis(q,vec3(0.,0.,size.z)));
    mat2 cov=outerProduct(x,x)+outerProduct(y,y)+outerProduct(z,z);
    float a=cov[0][0]+.25, b=cov[0][1], c=cov[1][1]+.25;
    float mid=(a+c)*.5;
    float delta=length(vec2(.5*(a-c),b));
    vec2 u=abs(b)<.00001?(a>=c?vec2(1.,0.):vec2(0.,1.)):normalize(vec2(b,mid+delta-a));
    vec2 v=vec2(-u.y,u.x);
    distanceFromCentre=position.xy*3.;
    vec2 sigma=min(vec2(512.),sqrt(max(vec2(.25),vec2(mid+delta,mid-delta))));
    vec2 shift=(u*distanceFromCentre.x*sigma.x+v*distanceFromCentre.y*sigma.y);
    gl_Position=p+vec4(shift*2./viewport*p.w,0.,0.);
  }
`
const fragmentShader = /* glsl */ `
  varying vec2 distanceFromCentre;
  varying vec4 tint;
  void main(){
    float radius2=dot(distanceFromCentre,distanceFromCentre);
    if(radius2>9.)discard;
    float alpha=tint.a*exp(-.5*radius2);
    if(alpha<.003)discard;
    gl_FragColor=vec4(tint.rgb,alpha);
    #include <colorspace_fragment>
  }
`

export function scanObject({ pos, color, splat }, material) {
  const n = pos.length / 3
  if (!splat) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(pos, 3))
    if (color) geo.setAttribute('color', new T.BufferAttribute(color, color.length / n))
    geo.computeBoundingSphere()
    const size = Math.max(0.008, Math.min(0.08, (geo.boundingSphere.radius * 2.8) / Math.sqrt(n)))
    return new T.Points(
      geo,
      new T.PointsMaterial({
        color: new T.Color(...material.color.slice(0, 3)),
        size,
        vertexColors: !!color
      })
    )
  }
  const rows = Math.ceil(n / 256),
    data = new Float32Array(1024 * rows * 4)
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < 3; j++) {
      data[k * 16 + j] = pos[k * 3 + j]
      data[k * 16 + 4 + j] = splat.scale[k * 3 + j]
      data[k * 16 + 12 + j] = color[k * 3 + j]
    }
    data[k * 16 + 3] = splat.opacity[k]
    for (let j = 0; j < 4; j++) data[k * 16 + 8 + j] = splat.rotation[k * 4 + j]
  }
  const samples = new T.DataTexture(data, 1024, rows, T.RGBAFormat, T.FloatType)
  samples.needsUpdate = true
  const geometry = new T.InstancedBufferGeometry()
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)
  )
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const order = new T.InstancedBufferAttribute(new Float32Array(n), 1)
  order.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('order', order)
  geometry.instanceCount = n
  const viewport = new T.Vector2()
  const mat = new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    uniforms: { samples: { value: samples }, viewport: { value: viewport } }
  })
  const mesh = new T.Mesh(geometry, mat)
  mesh.frustumCulled = false
  const previous = new T.Vector3(Infinity, 0, 0)
  const bins = new Uint32Array(16384),
    key = new Uint16Array(n),
    distance = new Float32Array(n)
  mesh.userData.project = (camera, renderer) => {
    renderer.getDrawingBufferSize(viewport)
    if (camera.position.distanceToSquared(previous) < 0.0004) return
    previous.copy(camera.position)
    let min = Infinity,
      max = -Infinity
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3] - previous.x,
        y = pos[i * 3 + 1] - previous.y,
        z = pos[i * 3 + 2] - previous.z
      distance[i] = x * x + y * y + z * z
      min = Math.min(distance[i], min)
      max = Math.max(distance[i], max)
    }
    // Stable far-to-near counting sort. Only the order buffer is uploaded
    // when the observer moves, never the whole cloud.
    const scale = (bins.length - 1) / (max - min || 1)
    bins.fill(0)
    for (let i = 0; i < n; i++) {
      key[i] = Math.floor((max - distance[i]) * scale)
      bins[key[i]]++
    }
    let start = 0
    for (let i = 0; i < bins.length; i++) {
      const count = bins[i]
      bins[i] = start
      start += count
    }
    for (let i = 0; i < n; i++) order.array[bins[key[i]]++] = i
    order.needsUpdate = true
  }
  return mesh
}
