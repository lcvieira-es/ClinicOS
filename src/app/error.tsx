'use client';

import { useEffect } from 'react';

/**
 * Erros de Server Action desatualizada acontecem quando o navegador ainda
 * guarda um chunk de uma build anterior (por exemplo, após reiniciar o dev ou
 * fazer deploy) e envia um action ID que o servidor atual não conhece.
 *
 * Não é uma falha do código da página: um recarregamento traifique o cliente
 * com os chunks da build vigente. Por isso oferecemos aqui um caminho de retry
 * explícito em vez de deixar a tela quebrada.
 */
function isStaleActionError(error: Error): boolean {
  return /Server Action unavailable|Failed to find Server Action|was not found on the server|UnrecognizedActionError/i.test(
    error.message,
  );
}

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const staleAction = isStaleActionError(error);

  useEffect(() => {
    console.error('[ClinicOS][error]', error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-navy-950 px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-white/20 bg-white/95 p-6 text-center shadow-pop">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100">
          <span className="text-2xl" aria-hidden>
            ⟳
          </span>
        </div>
        <h1 className="mt-4 text-[20px] font-bold text-navy-900">
          {staleAction ? 'Página desatualizada' : 'Algo deu errado'}
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-600">
          {staleAction
            ? 'Esta aba está usando uma versão antiga do sistema. Recarregue a página para continuar.'
            : 'Não foi possível concluir esta operação. Tente novamente.'}
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-xl bg-navy-900 px-5 py-2.5 text-[15px] font-bold text-white transition hover:bg-navy-800"
          >
            Recarregar página
          </button>
          {!staleAction ? (
            <button
              type="button"
              onClick={reset}
              className="rounded-xl border border-line px-5 py-2.5 text-[15px] font-bold text-navy-900 transition hover:bg-sky-50"
            >
              Tentar novamente
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
