import React, { useState, useEffect, useRef, useCallback } from 'react';
import { X, Download, ExternalLink, Loader2, AlertCircle, RotateCw, FolderInput, CheckCircle2, ArrowLeft, FileText, Image as ImageIcon } from 'lucide-react';
import { PdfPagesView } from './PdfPagesView';
import { DentalWhatsAppService } from '../../services/dentalWhatsAppService';
import { AttachToRecordModal } from './AttachToRecordModal';
import { db } from '../../lib/db';

export interface MediaViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  mediaUrl?: string | null;
  storagePath?: string | null;
  tenantId?: string;
  fileName?: string;
  mimeType?: string;
  /** Contexto para o fluxo "Anexar ao prontuário" (opcional). */
  messageId?: string | null;
  isGroup?: boolean;
  patientId?: string | null;
  patientName?: string | null;
  canAttachToRecord?: boolean;
}

export const MediaViewerModal: React.FC<MediaViewerModalProps> = ({
  isOpen,
  onClose,
  mediaUrl,
  storagePath,
  tenantId,
  fileName = 'arquivo',
  mimeType = '',
  messageId,
  isGroup = false,
  patientId,
  patientName,
  canAttachToRecord = false,
}) => {
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfBlobData, setPdfBlobData] = useState<Blob | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const activeBlobUrlRef = useRef<string | null>(null);
  const [pdfPageCount, setPdfPageCount] = useState<number>(0);
  const [imageLoaded, setImageLoaded] = useState(false);

  // Nova foto/arquivo: some o carregando anterior
  useEffect(() => {
    setImageLoaded(false);
    setPdfPageCount(0);
  }, [mediaUrl, storagePath]);

  // Tela cheia: a página de trás não rola enquanto o visualizador está aberto
  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  const isPdf = Boolean(
    (mimeType && mimeType.includes('pdf')) ||
    (fileName && fileName.toLowerCase().endsWith('.pdf')) ||
    (mediaUrl && mediaUrl.match(/\.pdf/i)) ||
    (storagePath && storagePath.toLowerCase().endsWith('.pdf'))
  );

  const isImage = Boolean(
    !isPdf && (
      (mimeType && mimeType.startsWith('image/')) ||
      (mediaUrl && mediaUrl.match(/\.(jpeg|jpg|png|webp|gif)/i)) ||
      (fileName && fileName.match(/\.(jpeg|jpg|png|webp|gif)$/i))
    )
  );

  const isVideo = Boolean(
    !isPdf && (
      (mimeType && mimeType.startsWith('video/')) ||
      (mediaUrl && mediaUrl.match(/\.(mp4|webm)/i)) ||
      (fileName && fileName.match(/\.(mp4|webm)$/i))
    )
  );

  // Anexar ao Prontuário: só é elegível para documento/imagem de contato individual (nunca grupo)
  const canOfferAttach = Boolean(messageId) && !isGroup && (isPdf || isImage);

  const [showAttachModal, setShowAttachModal] = useState(false);
  const [alreadyAttachedDoc, setAlreadyAttachedDoc] = useState<{ id: string; originalFilename: string } | null>(null);

  const refreshAttachedCheck = useCallback(() => {
    if (!canOfferAttach || !patientId || !tenantId || !messageId) {
      setAlreadyAttachedDoc(null);
      return;
    }
    DentalWhatsAppService.getAttachedClinicalDocument({ tenantId, patientId, messageId }).then(setAlreadyAttachedDoc);
  }, [canOfferAttach, patientId, tenantId, messageId]);

  // A Edge Function dental-whatsapp-attach-document insere via service_role no servidor,
  // fora do client-side `db` — sem recarregar o cache local, o documento só apareceria em
  // Pacientes > Documentos depois de um F5/login (mesma classe de bug já corrigida para os
  // Alertas de Saúde). refreshAttachedCheck cobre só o indicador "já anexado" deste viewer.
  const handleAttached = useCallback(() => {
    refreshAttachedCheck();
    db.refreshClinicalAttachments();
  }, [refreshAttachedCheck]);

  useEffect(() => {
    if (isOpen) {
      refreshAttachedCheck();
    } else {
      setAlreadyAttachedDoc(null);
      setShowAttachModal(false);
    }
  }, [isOpen, refreshAttachedCheck]);

  // Limpeza de Blob URLs para evitar memory leak
  const cleanupActiveBlob = useCallback(() => {
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }
  }, []);

  const handleClose = useCallback(() => {
    cleanupActiveBlob();
    setPdfBlobUrl(null);
    setPdfBlobData(null);
    setPdfError(null);
    setIsLoadingPdf(false);
    onClose();
  }, [cleanupActiveBlob, onClose]);

  // Carrega Blob seguro do PDF via Supabase Storage SDK ou fallback
  const loadPdfBlob = useCallback(async () => {
    if (!isOpen || !isPdf) return;

    setIsLoadingPdf(true);
    setPdfError(null);

    // Revoga URL anterior se houver
    cleanupActiveBlob();
    setPdfBlobUrl(null);
    setPdfBlobData(null);

    try {
      const res = await DentalWhatsAppService.resolveDocumentBlob({
        storagePath: storagePath || null,
        mediaUrl: mediaUrl || null,
        tenantId: tenantId || undefined,
        expectedMimeType: mimeType || 'application/pdf',
        fileName,
      });

      if (res.error || !res.blob) {
        console.warn('[MediaViewerModal] Falha ao resolver Blob de PDF:', res.error);
        setPdfError(res.error || 'Não foi possível carregar a visualização deste documento.');
        setIsLoadingPdf(false);
        return;
      }

      // Cria Object URL local no navegador (mesma origem -> zero ERR_BLOCKED_BY_CSP)
      const objectUrl = URL.createObjectURL(res.blob);
      activeBlobUrlRef.current = objectUrl;
      setPdfBlobData(res.blob);
      setPdfBlobUrl(objectUrl);
      setIsLoadingPdf(false);
    } catch (err: any) {
      console.error('[MediaViewerModal] Exceção ao resolver PDF:', err);
      setPdfError(err?.message || 'Erro inesperado ao processar documento.');
      setIsLoadingPdf(false);
    }
  }, [isOpen, isPdf, storagePath, mediaUrl, tenantId, mimeType, fileName, cleanupActiveBlob]);

  // Dispara carregamento ao abrir ou mudar referências de documento
  useEffect(() => {
    if (isOpen && isPdf) {
      loadPdfBlob();
    } else {
      cleanupActiveBlob();
      setPdfBlobUrl(null);
      setPdfBlobData(null);
      setPdfError(null);
      setIsLoadingPdf(false);
    }

    return () => {
      cleanupActiveBlob();
    };
  }, [isOpen, isPdf, storagePath, mediaUrl, loadPdfBlob, cleanupActiveBlob]);

  // Tecla Escape para fechar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  if (!isOpen || (!mediaUrl && !storagePath)) return null;

  const handleDownload = () => {
    if (pdfBlobData) {
      const tempUrl = URL.createObjectURL(pdfBlobData);
      const a = document.createElement('a');
      a.href = tempUrl;
      a.download = fileName || 'documento.pdf';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(tempUrl), 1000);
      return;
    }

    if (mediaUrl) {
      const a = document.createElement('a');
      a.href = mediaUrl;
      a.download = fileName || 'arquivo';
      a.target = '_blank';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  const handleOpenInNewTab = () => {
    if (pdfBlobUrl) {
      window.open(pdfBlobUrl, '_blank');
      return;
    }

    if (mediaUrl) {
      window.open(mediaUrl, '_blank');
    }
  };

  const kindLabel = isPdf
    ? pdfPageCount
      ? `PDF · ${pdfPageCount} ${pdfPageCount === 1 ? 'página' : 'páginas'}`
      : 'PDF'
    : isImage
    ? 'Foto'
    : isVideo
    ? 'Vídeo'
    : 'Arquivo';

  const iconBtn =
    'w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer text-white/90 hover:bg-white/10 lg:text-[#54656f] lg:hover:bg-black/[0.06]';

  return (
    // Tela cheia, como o visualizador do WhatsApp: preta no celular, cinza-clara no computador (WhatsApp Web).
    // (sem "items-center justify-center" na raiz: no celular o CSS global transformaria em gaveta de baixo)
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Visualizar ${fileName}`}
      className="fixed inset-0 z-50 flex flex-col bg-black lg:bg-[#e9edef]/[0.97] animate-in fade-in duration-150"
    >
      {/* Topo */}
      <div className="shrink-0 flex items-center gap-1 sm:gap-2 pl-1 pr-2 sm:px-4 pt-safe h-auto min-h-14 bg-black/60 lg:bg-[#f0f2f5] lg:border-b lg:border-[#d1d7db]">
        <button type="button" onClick={handleClose} className={`${iconBtn} lg:hidden`} aria-label="Voltar">
          <ArrowLeft className="w-6 h-6" />
        </button>
        <div className="hidden lg:flex w-10 h-10 rounded-full bg-[#dfe5e7] text-[#54656f] items-center justify-center shrink-0">
          {isPdf ? <FileText className="w-5 h-5" /> : <ImageIcon className="w-5 h-5" />}
        </div>
        <div className="min-w-0 flex-1 py-2">
          <p className="text-[15px] sm:text-base text-white lg:text-[#111b21] truncate leading-tight">{fileName}</p>
          <p className="text-[12.5px] text-white/60 lg:text-[#667781] leading-tight mt-0.5">{kindLabel}</p>
        </div>

        {canOfferAttach && patientId && canAttachToRecord && (
          alreadyAttachedDoc ? (
            <span
              className="hidden sm:inline-flex items-center gap-1.5 px-3 h-9 rounded-full text-[13px] text-[#25d366] lg:text-[#008069] bg-white/10 lg:bg-[#d8fdd2]"
              title="Este documento já está anexado ao prontuário."
            >
              <CheckCircle2 className="w-4 h-4" /> Já no prontuário
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setShowAttachModal(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-[#00a884] hover:bg-[#008f72] text-white text-[13px] font-medium cursor-pointer shrink-0"
              title="Anexar ao prontuário"
              aria-label="Anexar ao prontuário"
            >
              <FolderInput className="w-4 h-4" />
              <span className="hidden sm:inline">Anexar ao prontuário</span>
            </button>
          )
        )}
        {canOfferAttach && patientId && canAttachToRecord && alreadyAttachedDoc && (
          <span className="sm:hidden w-10 h-10 flex items-center justify-center text-[#25d366]" title="Já anexado ao prontuário">
            <CheckCircle2 className="w-5 h-5" />
          </span>
        )}
        <button type="button" onClick={handleDownload} className={iconBtn} title="Baixar" aria-label="Baixar arquivo">
          <Download className="w-5 h-5" />
        </button>
        <button type="button" onClick={handleOpenInNewTab} className={iconBtn} title="Abrir em outra aba" aria-label="Abrir em outra aba">
          <ExternalLink className="w-5 h-5" />
        </button>
        <button type="button" onClick={handleClose} className={`${iconBtn} hidden lg:flex`} title="Fechar (Esc)" aria-label="Fechar">
          <X className="w-6 h-6" />
        </button>
      </div>

      {canOfferAttach && !patientId && (
        <div className="shrink-0 px-4 py-2 text-[12.5px] text-amber-200 lg:text-amber-800 bg-amber-500/15 lg:bg-amber-50 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>Vincule este contato a um paciente para anexar o documento ao prontuário.</span>
        </div>
      )}

      {/* Conteúdo — sempre centralizado e ocupando a tela */}
      <div className="flex-1 min-h-0 relative flex items-center justify-center pb-safe">
        {isImage && mediaUrl && (
          <>
            {!imageLoaded && <Loader2 className="absolute w-8 h-8 animate-spin text-[#00a884]" />}
            <img
              src={mediaUrl}
              alt={fileName}
              onLoad={() => setImageLoaded(true)}
              className={`max-w-full max-h-full w-auto h-auto object-contain select-none lg:p-8 transition-opacity ${
                imageLoaded ? 'opacity-100' : 'opacity-0'
              }`}
              draggable={false}
            />
          </>
        )}

        {isVideo && mediaUrl && (
          <video src={mediaUrl} controls autoPlay playsInline className="max-w-full max-h-full lg:p-8" />
        )}

        {isPdf && (
          <>
            {isLoadingPdf && (
              <div className="flex flex-col items-center gap-3 text-white/70 lg:text-[#667781]">
                <Loader2 className="w-8 h-8 animate-spin text-[#00a884]" />
                <p className="text-sm">Abrindo documento…</p>
              </div>
            )}

            {!isLoadingPdf && pdfError && (
              <div className="flex flex-col items-center text-center max-w-sm px-6">
                <div className="w-14 h-14 rounded-full bg-white/10 lg:bg-white flex items-center justify-center text-rose-400 lg:text-rose-600 mb-4">
                  <AlertCircle className="w-7 h-7" />
                </div>
                <p className="text-base text-white lg:text-[#111b21] mb-1">Não deu para mostrar este documento aqui.</p>
                <p className="text-[13px] text-white/60 lg:text-[#667781] mb-6">{pdfError}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={loadPdfBlob}
                    className="h-10 px-4 rounded-full text-[13px] text-white lg:text-[#3b4a54] bg-white/10 hover:bg-white/15 lg:bg-white lg:hover:bg-[#f5f6f6] flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCw className="w-4 h-4" /> Tentar de novo
                  </button>
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="h-10 px-4 rounded-full text-[13px] font-medium bg-[#00a884] hover:bg-[#008f72] text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" /> Baixar arquivo
                  </button>
                </div>
              </div>
            )}

            {!isLoadingPdf && !pdfError && pdfBlobData && (
              <div className="absolute inset-0 bg-[#1f2c33] lg:bg-transparent">
                <PdfPagesView blob={pdfBlobData} onPageCount={setPdfPageCount} onError={setPdfError} />
              </div>
            )}
          </>
        )}

        {!isImage && !isVideo && !isPdf && (
          <div className="flex flex-col items-center text-center px-6">
            <div className="w-16 h-16 rounded-2xl bg-white/10 lg:bg-white flex items-center justify-center text-white/80 lg:text-[#54656f] mb-4">
              <FileText className="w-8 h-8" />
            </div>
            <p className="text-sm text-white/70 lg:text-[#667781] mb-5">Este tipo de arquivo não tem pré-visualização.</p>
            <button
              onClick={handleDownload}
              className="h-10 px-5 bg-[#00a884] hover:bg-[#008f72] text-white rounded-full text-[13px] font-medium flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" /> Baixar {fileName}
            </button>
          </div>
        )}
      </div>

      {showAttachModal && messageId && patientId && (
        <AttachToRecordModal
          isOpen={showAttachModal}
          onClose={() => setShowAttachModal(false)}
          messageId={messageId}
          patientId={patientId}
          patientName={patientName || 'Paciente'}
          fileName={fileName}
          isImage={isImage}
          tenantId={tenantId}
          onAttached={handleAttached}
        />
      )}
    </div>
  );
};
