"use client";
import { ProductionSkeleton } from "./ProductionSkeleton";
import { getIssuance as productionGetIssuance } from "@/app/actions/production/issuance-detail";
import { scanIssuance as productionScanIssuance } from "@/app/actions/production/scan";
import { issueMaterials as productionIssueMaterials } from "@/app/actions/production/issue";
import { actionResponse } from "@/lib/resources/action-response";

import React, { useState, useEffect, useRef, useCallback } from "react";
import ModalWrapper from "@/components/resources-suppliers/ModalWrapper";
import { ModalCloseButton } from "@/components/shared/ModalCloseContext";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { toast } from "sonner";
import {
  Camera,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  RefreshCw,
  Barcode,
  X,
} from "lucide-react";
import jsQR from "jsqr";
import { MaterialIssuanceDTO, LotReservationDTO } from "./types";
import { useIsAdmin } from "@/context/StaffContext";
import ActionConfirmModal from "@/components/shared/ActionConfirmModal";

interface MaterialIssuanceModalProps {
  open: boolean;
  onClose: () => void;
  issuanceId: number | null;
  initialIssuance?: MaterialIssuanceDTO | null;
  onSuccess: () => void;
}

// Audio feedback chime helper
const playBeep = (success: boolean) => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const audioCtx = new AudioContextClass();
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }

    if (success) {
      // Pleasant supermarket high chime
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, audioCtx.currentTime); // A5 note
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.22);
    } else {
      // Distinct supermarket error buzzer (two low harsh pulses)
      const now = audioCtx.currentTime;

      const osc1 = audioCtx.createOscillator();
      const gain1 = audioCtx.createGain();
      osc1.type = "sawtooth";
      osc1.frequency.setValueAtTime(200, now);
      gain1.gain.setValueAtTime(0.25, now);
      gain1.gain.exponentialRampToValueAtTime(0.01, now + 0.12);
      osc1.connect(gain1);
      gain1.connect(audioCtx.destination);
      osc1.start(now);
      osc1.stop(now + 0.12);

      const osc2 = audioCtx.createOscillator();
      const gain2 = audioCtx.createGain();
      osc2.type = "sawtooth";
      osc2.frequency.setValueAtTime(160, now + 0.15);
      gain2.gain.setValueAtTime(0.25, now + 0.15);
      gain2.gain.exponentialRampToValueAtTime(0.01, now + 0.32);
      osc2.connect(gain2);
      gain2.connect(audioCtx.destination);
      osc2.start(now + 0.15);
      osc2.stop(now + 0.32);
    }
  } catch (e) {
    console.warn("Audio playback error:", e);
  }
};

export default function MaterialIssuanceModal({
  open,
  onClose,
  issuanceId,
  initialIssuance = null,
  onSuccess,
}: MaterialIssuanceModalProps) {
  const isAdmin = useIsAdmin();
  const [issuance, setIssuance] = useState<MaterialIssuanceDTO | null>(initialIssuance);
  const [loading, setLoading] = useState<boolean>(!initialIssuance);
  const [issuing, setIssuing] = useState<boolean>(false);
  const [confirmIssueOpen, setConfirmIssueOpen] = useState<boolean>(false);

  // Last scanned item for live supermarket-style feedback
  const [lastScanned, setLastScanned] = useState<{
    itemName: string;
    itemCode: string;
    lotCode: string;
    reservedQuantity: number;
    uom: string;
  } | null>(null);
  const [cameraVisible, setCameraVisible] = useState<boolean>(true);

  // Camera & Scanner State
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animFrameIdRef = useRef<number | null>(null);

  const [stream, setStream] = useState<MediaStream | null>(null);
  const [hasCamera, setHasCamera] = useState<boolean>(false);
  const [cameraLoading, setCameraLoading] = useState<boolean>(false);
  const [scanStatus, setScanStatus] = useState<"idle" | "success" | "error" | "already_scanned">("idle");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [timeLeft, setTimeLeft] = useState<number>(60);
  const [isTimedOut, setIsTimedOut] = useState<boolean>(false);
  const [manualLotInput, setManualLotInput] = useState<string>("");

  // Fetch Issuance Details
  const fetchDetails = async (silent = false) => {
    if (!issuanceId) return;
    if (!silent) setLoading(true);
    try {
      const res = await actionResponse(productionGetIssuance(issuanceId));
      if (res.data?.success && res.data.data) {
        const issData: MaterialIssuanceDTO = res.data.data;
        setIssuance(issData);
      }
    } catch (err: any) {
      console.error(err);
      if (!silent) toast.error("Failed to load material issuance.");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    if (open && issuanceId) {
      const hasInitial = Boolean(initialIssuance && initialIssuance.issuanceId === issuanceId);
      if (hasInitial) {
        setIssuance(initialIssuance);
        setLoading(false);
        // Quietly refresh in the background so the modal opens instantaneously with zero spinner
        void fetchDetails(true);
      } else {
        setIssuance(null);
        void fetchDetails(false);
      }
      setCameraVisible(true);
    } else {
      stopCamera();
    }
  }, [open, issuanceId]);

  // Derived lot verification status
  const verifiedLotIds = new Set(
    (issuance?.scans ?? []).filter((s) => s.isVerified).map((s) => s.lotId)
  );
  const totalLots = issuance?.reservations?.length ?? 0;
  const verifiedCount = issuance?.reservations?.filter((r) => verifiedLotIds.has(r.lotId)).length ?? 0;
  const allVerified = totalLots > 0 && verifiedCount === totalLots;
  const isAlreadyIssued = issuance?.status === "Issued";

  // Stop camera tracks
  const stopCamera = useCallback(() => {
    if (animFrameIdRef.current) {
      cancelAnimationFrame(animFrameIdRef.current);
      animFrameIdRef.current = null;
    }
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      setStream(null);
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setHasCamera(false);
  }, [stream]);

  // Start / restart camera
  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraLoading(true);
    setErrorMessage("");
    setScanStatus("idle");
    setTimeLeft(60);
    setIsTimedOut(false);

    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const s = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        setStream(s);
        setHasCamera(true);

        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.onloadedmetadata = () => {
            videoRef.current?.play().catch(console.error);
          };
        }
      } else {
        setHasCamera(false);
        setErrorMessage("Camera access is not supported on this browser.");
      }
    } catch (err: any) {
      console.warn("Camera start error:", err);
      setHasCamera(false);
      setErrorMessage(
        err.name === "NotAllowedError"
          ? "Camera permission denied. Please allow camera permissions."
          : "Unable to connect to camera device."
      );
    } finally {
      setCameraLoading(false);
    }
  }, [stopCamera]);

  // Attach stream whenever stream state changes
  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      videoRef.current.onloadedmetadata = () => {
        videoRef.current?.play().catch(console.error);
      };
    }
  }, [stream]);

  // Auto-start camera when modal opens with unverified lots (never while still loading or already issued)
  useEffect(() => {
    if (open && !loading && issuance && cameraVisible && !allVerified && !isAlreadyIssued && !stream && !isTimedOut) {
      startCamera();
    }
  }, [open, loading, issuance, cameraVisible, allVerified, isAlreadyIssued, stream, isTimedOut, startCamera]);

  // 1-minute (60 seconds) auto-close countdown timer
  useEffect(() => {
    if (!open || !cameraVisible || isTimedOut || scanStatus === "success" || allVerified) return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setIsTimedOut(true);
          stopCamera();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [open, cameraVisible, isTimedOut, scanStatus, allVerified, stopCamera]);

  // Rescan button handler (reopens camera, resets timer back to 60s)
  const handleRescan = () => {
    setCameraVisible(true);
    startCamera();
  };

  // Close camera button handler
  const handleCloseCamera = () => {
    stopCamera();
    setCameraVisible(false);
  };

  // Parse QR code payload (from Goods & Receiving Stock-In / Put-Away QR code)
  const parseCodeString = (raw: string): string => {
    try {
      const parsed = typeof raw === "object" ? raw : JSON.parse(raw);
      if (parsed.lot) return String(parsed.lot).trim();
      if (parsed.lotCode) return String(parsed.lotCode).trim();
      if (parsed.lot_code) return String(parsed.lot_code).trim();
      if (parsed.lotNo) return String(parsed.lotNo).trim();
      if (parsed.code) return String(parsed.code).trim();
    } catch {
      // plain text string
    }
    return String(raw).trim();
  };

  // Verify and record scan against backend (Supermarket-style: scans in ANY order)
  const verifyAndRecordScan = async (rawCode: string) => {
    const code = parseCodeString(rawCode);

    if (!code) {
      setScanStatus("error");
      setErrorMessage("Error: QR code cannot be found.");
      playBeep(false);
      toast.error("Error: QR code cannot be found.");
      setTimeout(() => setScanStatus("idle"), 1800);
      return;
    }

    const trimmedCode = code.toUpperCase();
    const reservations = issuance?.reservations ?? [];

    // Find if this scanned QR code matches ANY reserved lot in this issuance
    const matchingReservation = reservations.find((res) => {
      const resCode = (res.lotCode || "").toUpperCase();
      return resCode === trimmedCode || trimmedCode.includes(resCode) || resCode.includes(trimmedCode);
    });

    if (!matchingReservation) {
      setScanStatus("error");
      setErrorMessage("Error: QR code cannot be found.");
      playBeep(false);
      toast.error("Error: QR code cannot be found.");
      setTimeout(() => setScanStatus("idle"), 1800);
      return;
    }

    // Check if this lot was already verified - CANNOT SCAN IT ANYMORE!
    if (verifiedLotIds.has(matchingReservation.lotId)) {
      setScanStatus("already_scanned");
      const alreadyMsg = `Already Scanned: ${matchingReservation.itemName} has already been verified and cannot be scanned again.`;
      setErrorMessage(alreadyMsg);
      playBeep(false);
      toast.error(alreadyMsg);
      setTimeout(() => {
        setScanStatus("idle");
      }, 2000);
      return;
    }

    try {
      if (!issuanceId) return;
      const res = await actionResponse(productionScanIssuance(issuanceId, {
        qrRaw: rawCode,
        ingredientId: matchingReservation.ingredientId,
        scannedBy: issuance?.issuedBy || "Inventory Manager",
      }));

      if (res.data?.success && res.data.verified) {
        setScanStatus("success");
        setErrorMessage("");
        setLastScanned({
          itemName: matchingReservation.itemName,
          itemCode: matchingReservation.itemCode || "—",
          lotCode: matchingReservation.lotCode,
          reservedQuantity: Number(matchingReservation.reservedQuantity),
          uom: "kg",
        });
        playBeep(true);
        toast.success(`Success: ${matchingReservation.itemName} verified!`);

        // Refresh issuance details from backend
        await fetchDetails();

        // Brief delay before camera resumes scanning for next material
        setTimeout(() => {
          setScanStatus("idle");
        }, 1200);
      } else {
        setScanStatus("error");
        setErrorMessage("Error: QR code cannot be found.");
        playBeep(false);
        toast.error("Error: QR code cannot be found.");
        setTimeout(() => setScanStatus("idle"), 1800);
      }
    } catch (err: any) {
      console.error(err);
      setScanStatus("error");
      setErrorMessage("Error: QR code cannot be found.");
      playBeep(false);
      toast.error("Error: QR code cannot be found.");
      setTimeout(() => setScanStatus("idle"), 1800);
    }
  };

  // Real-time video frame processing with jsQR
  useEffect(() => {
    if (
      !open ||
      !cameraVisible ||
      !hasCamera ||
      isTimedOut ||
      scanStatus === "success" ||
      scanStatus === "error" ||
      scanStatus === "already_scanned" ||
      allVerified
    ) {
      return;
    }

    let isScanning = true;

    const scanTick = () => {
      if (!isScanning) return;

      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
        const width = video.videoWidth;
        const height = video.videoHeight;

        if (width > 0 && height > 0) {
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, width, height);
            try {
              const imageData = ctx.getImageData(0, 0, width, height);
              const qrResult = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: "attemptBoth", // Scans both normal and inverted QR codes
              });

              if (qrResult && qrResult.data) {
                isScanning = false;
                verifyAndRecordScan(qrResult.data);
                return;
              }
            } catch {
              // frame processing error ignore
            }
          }
        }
      }

      animFrameIdRef.current = requestAnimationFrame(scanTick);
    };

    animFrameIdRef.current = requestAnimationFrame(scanTick);

    return () => {
      isScanning = false;
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }
    };
  }, [open, cameraVisible, hasCamera, isTimedOut, scanStatus, allVerified, issuance]);

  // Final Issue Materials
  const handleIssueMaterials = async () => {
    if (!allVerified && !isAlreadyIssued) {
      toast.error("Please verify all ingredient lots before issuing.");
      return;
    }

    setIssuing(true);
    try {
      if (!issuanceId) return;
      const res = await actionResponse(productionIssueMaterials(issuanceId, {
        issuedBy: issuance?.issuedBy || "Inventory Manager",
      }));

      if (res.data?.success) {
        toast.success("Materials issued! The batch is now in Production Tracking, waiting for the Head Cook to start it.");
        onSuccess();
        onClose();
      } else {
        toast.error(res.data?.message || "Failed to issue materials.");
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.message || "An error occurred during issuance.");
    } finally {
      setIssuing(false);
    }
  };

  if (!issuanceId) return null;

  return (
    <ModalWrapper
      open={open}
      title={`Material Issuance: ${issuance?.issuanceNumber || "Loading..."}`}
      onClose={() => {
        stopCamera();
        onClose();
      }}
      size="max-w-[640px]"
    >
      {/* Hidden canvas for jsQR analysis */}
      <canvas ref={canvasRef} className="hidden" />

      <div className="space-y-5">
        {loading && <ProductionSkeleton />}
        {/* Header Summary Card */}
        {issuance && (
          <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-control bg-surface-secondary/40 border border-divider">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-text-primary type-body">{issuance.productName}</span>
              </div>
              <div className="flex items-center gap-3 type-caption text-text-muted mt-0.5">
                <span>Request No: {issuance.reqNumber}</span>
                <span>•</span>
                <span>Recipe: {issuance.recipeName}</span>
                <span>•</span>
                <span>Target: {issuance.requestQuantity} units</span>
                <span>•</span>
                <span>Issued By: {issuance.issuedBy}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={issuance.status} />
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* QR CODE SCANNER SECTION - APPEARS DIRECTLY ON TOP OF MATERIAL ISSUANCE    */}
        {/* ========================================================================= */}
        {!isAlreadyIssued && !allVerified && cameraVisible && (
          <div className="rounded-control border border-divider bg-surface shadow-card overflow-hidden animate-in fade-in duration-200">
            {/* Panel Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-divider bg-surface-secondary/40">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-control bg-brand text-text-inverse flex items-center justify-center shrink-0">
                  <Camera size={15} />
                </div>
                <div>
                  <h4 className="type-table-header text-text-primary uppercase tracking-wider">
                    QR Code Scanner
                  </h4>
                  <p className="type-caption text-text-muted">
                    Point camera at Goods &amp; Receiving packaging QR code
                  </p>
                </div>
              </div>
            </div>

            {/* Body: 2-Column Responsive Layout */}
            <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
              {/* Left Column: Camera Viewfinder */}
              <div className="relative w-full aspect-4/3 bg-black rounded-control overflow-hidden flex items-center justify-center border border-divider">
                {/* 1. Timed Out Overlay (1 minute inactivity) - purely informative, no buttons here */}
                {isTimedOut ? (
                  <div className="flex flex-col items-center justify-center text-center p-6 text-text-muted gap-2 z-20 w-full h-full bg-black/95">
                    <div className="w-10 h-10 rounded-full bg-surface-secondary/20 border border-divider flex items-center justify-center text-text-primary">
                      <AlertCircle className="w-5 h-5 text-text-primary" />
                    </div>
                    <div>
                      <p className="type-caption font-semibold text-text-primary">Camera Session Timed Out</p>
                      <p className="type-caption text-text-muted mt-0.5 max-w-[220px]">
                        Auto-closed after 1 minute of inactivity.
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* 2. Video Element (Always mounted) */}
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${hasCamera && !isTimedOut ? "block" : "hidden"}`}
                />

                {/* 3. Fallback / Loading State */}
                {!isTimedOut && !hasCamera && (
                  <div className="flex flex-col items-center justify-center text-center p-5 text-text-muted gap-2">
                    {cameraLoading ? (
                      <>
                        <ProductionSkeleton />
                        <p className="type-caption font-semibold text-text-primary">Initializing Camera...</p>
                        <p className="type-caption text-text-muted">Requesting video stream</p>
                      </>
                    ) : (
                      <>
                        <Barcode className="w-10 h-10 text-text-muted/40 mb-1 animate-pulse" />
                        <p className="type-caption font-semibold text-text-primary">Camera Scanner Inactive</p>
                        <p className="type-caption text-text-muted max-w-[200px]">
                          {errorMessage || "Camera unavailable."}
                        </p>
                        <div className="flex items-center gap-2 mt-3 w-full max-w-xs">
                          <input
                            type="text"
                            placeholder="Enter QR or Lot Code..."
                            value={manualLotInput}
                            onChange={(e) => setManualLotInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && manualLotInput.trim()) {
                                e.preventDefault();
                                verifyAndRecordScan(manualLotInput.trim());
                                setManualLotInput("");
                              }
                            }}
                            className="h-8 px-2.5 text-xs border border-divider rounded-control flex-1 bg-surface text-text-primary"
                          />
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              if (manualLotInput.trim()) {
                                verifyAndRecordScan(manualLotInput.trim());
                                setManualLotInput("");
                              }
                            }}
                            className="h-8 text-xs font-medium cursor-pointer"
                          >
                            Verify
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* 4. Scanning Reticle & Laser */}
                {!isTimedOut && hasCamera && scanStatus === "idle" && (
                  <div className="absolute inset-5 border-2 border-text-primary/40 rounded-control pointer-events-none flex flex-col justify-between p-2">
                    <div className="absolute inset-x-2 top-0 h-0.5 bg-text-primary/80 shadow-[0_0_8px_rgba(255,255,255,0.8)] animate-pulse" />
                    <div className="flex justify-between">
                      <div className="w-3 h-3 border-t-2 border-l-2 border-text-primary" />
                      <div className="w-3 h-3 border-t-2 border-r-2 border-text-primary" />
                    </div>
                    <div className="text-center">
                      <span className="type-overline uppercase tracking-wider bg-black/75 text-white px-2.5 py-0.5 rounded-control border border-white/20">
                        ALIGN QR CODE
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <div className="w-3 h-3 border-b-2 border-l-2 border-text-primary" />
                      <div className="w-3 h-3 border-b-2 border-r-2 border-text-primary" />
                    </div>
                  </div>
                )}

                {/* 5. Success Overlay */}
                {scanStatus === "success" && (
                  <div className="absolute inset-0 bg-surface/95 backdrop-blur-xs flex flex-col items-center justify-center gap-1.5 animate-in fade-in z-20">
                    <div className="w-10 h-10 rounded-full bg-badge-success-bg text-badge-success-text flex items-center justify-center">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <p className="type-caption font-semibold text-text-primary">Success: Material Verified!</p>
                    <p className="type-caption text-text-muted">
                      {lastScanned?.itemName} • {lastScanned?.lotCode}
                    </p>
                  </div>
                )}

                {/* 6. Already Scanned Overlay */}
                {scanStatus === "already_scanned" && (
                  <div className="absolute inset-0 bg-surface/95 backdrop-blur-xs flex flex-col items-center justify-center gap-2 animate-in fade-in z-20 p-4 text-center">
                    <div className="w-10 h-10 rounded-full bg-status-danger/15 text-status-danger border border-status-danger/20 flex items-center justify-center">
                      <AlertTriangle className="w-6 h-6" />
                    </div>
                    <p className="type-caption font-semibold text-text-primary">Already Scanned</p>
                    <p className="type-caption text-text-muted max-w-[220px]">
                      {errorMessage || "This material has already been verified and cannot be scanned again."}
                    </p>
                  </div>
                )}

                {/* 7. Error Overlay */}
                {scanStatus === "error" && (
                  <div className="absolute inset-0 bg-surface/95 backdrop-blur-xs flex flex-col items-center justify-center gap-2 animate-in fade-in z-20 p-4 text-center">
                    <div className="w-10 h-10 rounded-full bg-status-danger/15 text-status-danger border border-status-danger/20 flex items-center justify-center">
                      <AlertCircle className="w-6 h-6" />
                    </div>
                    <p className="type-caption font-semibold text-text-primary">Scan Error</p>
                    <p className="type-caption text-text-muted max-w-[220px]">
                      {errorMessage || "Error: QR code cannot be found."}
                    </p>
                  </div>
                )}
              </div>

              {/* Right Column: Simple Scanner Monitor + Controls */}
              <div className="space-y-3">
                <div className="p-3 rounded-control border border-divider bg-surface-secondary/40 space-y-2.5">
                  <div className="flex items-center justify-between type-caption">
                    <span className="font-semibold text-text-primary flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-brand animate-pulse" />
                      QR Scanner
                    </span>
                    <span className="type-caption px-2 py-0.5 rounded-control bg-surface border border-divider text-text-primary font-semibold">
                      {totalLots - verifiedCount} remaining
                    </span>
                  </div>

                  {lastScanned ? (
                    <div className="p-2.5 rounded-control bg-surface border border-divider space-y-1 animate-in fade-in type-caption">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-text-primary">{lastScanned.itemName}</span>
                        <StatusBadge status="Success">Success</StatusBadge>
                      </div>
                      <div className="type-caption text-text-muted flex items-center justify-between">
                        <span>Lot: {lastScanned.lotCode}</span>
                        <span>{lastScanned.reservedQuantity} kg</span>
                      </div>
                    </div>
                  ) : (
                    <div className="py-3 px-2 text-center type-caption text-text-muted">
                      Ready to scan. Point camera at packaging QR code.
                    </div>
                  )}
                </div>

                {/* Status Feedback Banners */}
                {scanStatus === "already_scanned" && (
                  <div className="flex items-center gap-2 p-2.5 rounded-control border border-status-danger/30 bg-status-danger/10 text-text-primary type-caption animate-shake">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-status-danger" />
                    <span className="font-semibold">{errorMessage || "Already Scanned: This material cannot be scanned again."}</span>
                  </div>
                )}

                {scanStatus === "error" && (
                  <div className="flex items-center gap-2 p-2.5 rounded-control border border-status-danger/30 bg-status-danger/10 text-text-primary type-caption animate-shake">
                    <AlertCircle className="w-4 h-4 shrink-0 text-status-danger" />
                    <span className="font-semibold">{errorMessage || "Error: QR code cannot be found."}</span>
                  </div>
                )}

                {scanStatus === "success" && (
                  <div className="flex items-center gap-2 p-2.5 rounded-control border border-divider bg-surface-secondary text-text-primary type-caption animate-in fade-in">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-brand" />
                    <span className="font-semibold">
                      Success: {lastScanned ? `${lastScanned.itemName} verified!` : "Material verified!"}
                    </span>
                  </div>
                )}

                {scanStatus === "idle" && !isTimedOut && (
                  <div className="p-2.5 rounded-control border border-divider bg-surface type-caption text-text-muted flex items-center gap-2">
                    <Barcode className="w-4 h-4 text-brand shrink-0 animate-pulse" />
                    <span className="type-caption">Ready to scan...</span>
                  </div>
                )}

                {isTimedOut && (
                  <div className="p-3 rounded-control border border-divider bg-surface-secondary/40 type-caption text-text-muted flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-text-primary shrink-0" />
                    <span className="type-caption">Camera session timed out. Click Rescan to resume.</span>
                  </div>
                )}

                {/* Close and Rescan buttons */}
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCloseCamera}
                    className="flex-1 type-caption border-divider hover:bg-surface-hover font-semibold cursor-pointer rounded-control"
                  >
                    <X className="w-3.5 h-3.5 mr-1" /> Close Camera
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleRescan}
                    className="flex-1 type-caption font-semibold bg-button-primary text-text-inverse hover:bg-button-primary-hover cursor-pointer shadow-card rounded-control"
                  >
                    <RefreshCw className="w-3.5 h-3.5 mr-1" /> Rescan
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Collapsed / Reopen Camera Button if camera was closed */}
        {!isAlreadyIssued && !allVerified && !cameraVisible && (
          <div className="flex items-center justify-between p-3 rounded-control border border-divider bg-surface shadow-card">
            <div className="flex items-center gap-2 type-caption">
              <Camera className="w-4 h-4 text-text-primary" />
              <span className="font-semibold text-text-primary">Camera Scanner Closed</span>
              <span className="text-text-muted">— You can reopen the camera anytime to scan packaging QR codes.</span>
            </div>
            <Button
              size="sm"
              onClick={handleRescan}
              className="type-caption font-semibold bg-button-primary text-text-inverse hover:bg-button-primary-hover cursor-pointer shadow-card rounded-control"
            >
              <Camera className="w-3.5 h-3.5 mr-1.5" /> Open Camera Scanner
            </Button>
          </div>
        )}

        {/* All Lots Verified Banner */}
        {allVerified && !isAlreadyIssued && (
          <div className="flex items-center justify-between p-3.5 rounded-control border border-badge-success-border bg-badge-success-bg text-badge-success-text">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-badge-success-bg border border-badge-success-border text-badge-success-text flex items-center justify-center font-semibold type-caption">
                ✓
              </div>
              <div>
                <h4 className="type-table-header uppercase text-badge-success-text">All Material Lots Successfully Verified!</h4>
                <p className="type-caption text-badge-success-text opacity-90">
                  All {totalLots} required ingredient lots have been confirmed by QR code. You can now issue the materials.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Verification Progress Bar */}
        <div className="p-4 rounded-control border border-divider bg-surface space-y-2 shadow-card">
          <div className="flex items-center justify-between type-caption">
            <span className="font-semibold text-text-primary">Verification Progress</span>
            <span className="font-semibold text-text-primary">
              {verifiedCount} of {totalLots} lots verified ({totalLots > 0 ? Math.round((verifiedCount / totalLots) * 100) : 0}%)
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-surface-secondary overflow-hidden">
            <div
              className="h-full bg-brand transition-all duration-300"
              style={{ width: `${totalLots > 0 ? (verifiedCount / totalLots) * 100 : 0}%` }}
            />
          </div>
        </div>

        {/* Material Lot Verification Table */}
        <div className="space-y-2">
          <h4 className="type-table-header text-text-primary uppercase tracking-wider">
            Material Lot Verification
          </h4>

          <div className="border border-divider rounded-control overflow-hidden bg-surface shadow-card">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse type-body">
                <thead className="border-b border-divider bg-surface-secondary">
                  <tr className="table-head-row text-left type-table-header uppercase text-text-muted whitespace-nowrap">
                    <th className="table-th px-4 py-3">Ingredient Name</th>
                    <th className="table-th px-4 py-3">Supply No.</th>
                    <th className="table-th px-4 py-3">Suggested Lot</th>
                    <th className="table-th px-4 py-3 text-right">Reserved Qty</th>
                    {issuance?.reservations?.some((r) => Boolean(r.expiryDate)) && (
                      <th className="table-th px-4 py-3">Expiry Date</th>
                    )}
                    <th className="table-th px-4 py-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {issuance?.reservations?.map((res) => {
                    const isVerified = verifiedLotIds.has(res.lotId);
                    const isJustVerified = lastScanned?.lotCode === res.lotCode;

                    return (
                      <tr
                        key={res.reservationId}
                        className={`table-row hover:bg-surface-hover/50 transition-colors ${
                          isJustVerified ? "bg-surface-secondary/50" : ""
                        }`}
                      >
                        {/* Ingredient Name */}
                        <td className="table-td px-4 py-3.5 type-body font-semibold text-text-primary">
                          {res.itemName}
                        </td>

                        {/* Supply No. */}
                        <td className="table-td px-4 py-3.5 type-body text-text-muted whitespace-nowrap">
                          {res.itemCode || "—"}
                        </td>

                        {/* Suggested Lot Code */}
                        <td className="table-td px-4 py-3.5 type-body font-medium text-text-primary whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => !isVerified && !isAlreadyIssued && verifyAndRecordScan(res.lotCode)}
                            disabled={isVerified || isAlreadyIssued}
                            title={isVerified ? "Verified" : "Click to verify lot"}
                            className={`px-2.5 py-0.5 rounded-control type-caption font-semibold border ${
                              isVerified || isAlreadyIssued
                                ? "bg-surface-secondary text-text-primary border-divider cursor-default"
                                : "bg-surface-secondary text-text-primary border-divider hover:border-brand cursor-pointer hover:bg-surface-hover"
                            }`}
                          >
                            {res.lotCode}
                          </button>
                        </td>

                        {/* Reserved Quantity */}
                        <td className="table-td px-4 py-3.5 type-body text-right font-semibold text-text-primary whitespace-nowrap">
                          {res.reservedQuantity}
                        </td>

                        {/* Expiry Date */}
                        {issuance?.reservations?.some((r) => Boolean(r.expiryDate)) && (
                          <td className="table-td px-4 py-3.5 type-body text-text-muted whitespace-nowrap">
                            {res.expiryDate ? new Date(res.expiryDate).toLocaleDateString() : "No Expiry"}
                          </td>
                        )}

                        {/* Status Column */}
                        <td className="table-td px-4 py-3.5 text-center whitespace-nowrap">
                          {isVerified || isAlreadyIssued ? (
                            <StatusBadge status="Verified">Verified</StatusBadge>
                          ) : (
                            <StatusBadge status="Pending">Pending Scan</StatusBadge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {(!issuance?.reservations || issuance.reservations.length === 0) && (
                    <tr>
                      <td colSpan={issuance?.reservations?.some((r) => Boolean(r.expiryDate)) ? 6 : 5} className="py-8 text-center type-caption text-text-muted">
                        No material reservations recorded for this issuance.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Modal Bottom Actions */}
        <div className="flex items-center justify-between pt-4 border-t border-divider">
          <ModalCloseButton
            type="button"
            variant="outline"
            fallbackOnClose={() => {
              stopCamera();
              onClose();
            }}
            className="type-body font-semibold px-5 py-2.5 rounded-control border border-divider bg-surface hover:bg-surface-hover text-text-primary cursor-pointer"
          >
            Close
          </ModalCloseButton>

          {!isAlreadyIssued ? (
            !isAdmin ? (
              <Button
                type="button"
                onClick={() => {
                  if (!allVerified && !isAlreadyIssued) {
                    toast.error("Please verify all ingredient lots before issuing.");
                    return;
                  }
                  setConfirmIssueOpen(true);
                }}
                disabled={!allVerified || issuing}
                className={`type-body font-semibold px-5 py-2.5 rounded-control transition-all shadow-card ${
                  allVerified
                    ? "bg-button-primary text-text-inverse hover:bg-button-primary-hover cursor-pointer"
                    : "bg-surface-secondary text-text-muted cursor-not-allowed"
                }`}
              >
                {issuing ? "Issuing..." : "Issue Materials"}
              </Button>
            ) : (
              <span className="type-caption text-text-muted italic">
                Admin View-Only Mode (Materials issued by IMS Manager)
              </span>
            )
          ) : (
            <span className="type-caption font-semibold text-text-primary bg-surface-secondary border border-divider px-3 py-1.5 rounded-control">
              Materials Issued
            </span>
          )}
        </div>
      </div>

      {/* Confirm Material Issuance Modal (PO/PR Format) */}
      <ActionConfirmModal
        open={confirmIssueOpen}
        title="Confirm Material Issuance"
        subtitle={`Issuance No: ${issuance?.issuanceNumber || "—"} • Request No: ${issuance?.reqNumber || "—"}`}
        description={`Are you sure you want to issue all ${totalLots} verified material lot(s) for ${issuance?.productName || "this request"}? This will deduct the reserved lots from stock and send the batch to Production Tracking as Not Yet Started.`}
        confirmText="Confirm Issuance"
        loading={issuing}
        loadingText="Issuing..."
        onConfirm={async () => {
          await handleIssueMaterials();
          setConfirmIssueOpen(false);
        }}
        onClose={() => setConfirmIssueOpen(false)}
      />
    </ModalWrapper>
  );
}
