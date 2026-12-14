'use client';

import { Canvas } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import { Suspense } from 'react';

function Model({ url }: { url: string }) {
  const gltf = useGLTF(url);
  return <primitive object={gltf.scene} position={[0, -1.2, 0]} />;
}

export default function LibrasAvatarViewer({ assetUrl }: { assetUrl?: string | null }) {
  if (!assetUrl) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center rounded-xl bg-navy-900/5 border border-dashed border-line text-center px-4">
        <div>
          <p className="text-sm font-medium text-navy-900">Avatar 3D não configurado</p>
          <p className="mt-1 text-xs text-ink-500">Configure um asset GLB/GLTF validado para habilitar visualização. Sem asset, nenhuma sinalização é exibida.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="aspect-[4/3] overflow-hidden rounded-xl border border-line bg-surface-50">
      <Canvas camera={{ position: [0, 1.2, 2.2], fov: 40 }}>
        <ambientLight intensity={1.1} />
        <directionalLight position={[2, 3, 2]} intensity={1.2} />
        <Suspense fallback={null}>
          <Model url={assetUrl} />
        </Suspense>
        <OrbitControls enablePan={false} />
      </Canvas>
    </div>
  );
}
