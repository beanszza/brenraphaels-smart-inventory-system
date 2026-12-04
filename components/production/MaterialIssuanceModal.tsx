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
  Check,
  AlertCircle,
  AlertTriangle,
  ScanLine,
} from "lucide-react";
import jsQR from "jsqr";
import { MaterialIssuanceDTO } from "./types";
import { useIsAdmin } from "@/context/StaffContext";
import ActionConfirmModal from "@/components/shared/ActionConfirmModal";

export interface MaterialIssuanceModalProps {
  open: boolean;
  onClose: () => void;
  issuanceId: number | null;
  initialIssuance?: MaterialIssuanceDTO | null;
  onIssuanceChange?: (updated: MaterialIssuanceDTO) => void;
  onSuccess: (updated?: MaterialIssuanceDTO) => void;
  asPage?: boolean;
}

function formatShortDate(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

// Audio feedback chime helper
const playBeep = (success: boolean) => {
  try {
    const AudioContextClass =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const audioCtx = new AudioContextClass();
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }

    if (success) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.22);
    } else {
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
  onIssuanceChange,
  onSuccess,
  asPage = false,
}: MaterialIssuanceModalProps) {
  const isAdmin = useIsAdmin();
  const [issuance, setIssuance] = useState<MaterialIssuanceDTO | null>(initialIssuance);
  const [loading, setLoading] = useState<boolean>(!initialIssuance);
  const [issuing, setIssuing] = useState<boolean>(false);
  const [confirmIssueOpen, setConfirmIssueOpen] = useState<boolean>(false);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState<boolean>(false);

  // Last scanned item for live scan feedback
  const [lastScanned, setLastScanned] = useState<{
    itemName: string;
    itemCode: string;
    lotCode: string;
    reservedQuantity: number;
    uom: string;
  } | null>(null);
  const [cameraVisible, setCameraVisible] = useState<boolean>(false);

  // Camera & Scanner State
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animFrameIdRef = useRef<number | null>(null);
  const scanInFlightRef = useRef<boolean>(false);
  const streamRef = useRef<MediaStream | null>(null);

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
    } catch (err: unknown) {
      console.error(err);
      if (!silent) toast.error("Failed to load material issuance.");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Stop camera tracks
  const stopCamera = useCallback(() => {
    if (animFrameIdRef.current) {
      cancelAnimationFrame(animFrameIdRef.current);
      animFrameIdRef.current = null;
    }
    const activeStream = streamRef.current;
    if (activeStream) {
      activeStream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setStream(null);
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setHasCamera(false);
  }, []);

  // Ensure camera is always stopped when unmounting full-page view
  useEffect(() => {
    return () => {
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (open && issuanceId) {
      const hasInitial = Boolean(initialIssuance && initialIssuance.issuanceId === issuanceId);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset modal scanner state when opening a new issuance
      setScanStatus("idle");
      setErrorMessage("");
      setIsTimedOut(false);
      setLastScanned(null);
      if (hasInitial && initialIssuance) {
        setIssuance(initialIssuance);
        setLoading(false);
        setCameraVisible(initialIssuance.status !== "Issued");
      } else {
        setIssuance(null);
        setCameraVisible(true);
        void fetchDetails(false);
      }
    } else {
      stopCamera();
      setCameraVisible(false);
    }
  }, [open, issuanceId]);

  // Derived lot verification status
  const verifiedLotIds = new Set(
    (issuance?.scans ?? []).filter((s) => s.isVerified).map((s) => s.lotId)
  );
  const totalLots = issuance?.reservations?.length ?? 0;
  const verifiedCount = issuance?.reservations?.filter((r) => verifiedLotIds.has(r.lotId)).length ?? 0;
  const remainingCount = Math.max(0, totalLots - verifiedCount);
  const allVerified = totalLots > 0 && verifiedCount === totalLots;
  const isAlreadyIssued = issuance?.status === "Issued";
  const progressPct = totalLots > 0 ? Math.round((verifiedCount / totalLots) * 100) : 0;
  const hasExpiryDates = Boolean(issuance?.reservations?.some((r) => Boolean(r.expiryDate)));
  const issuedDateLabel = formatShortDate(issuance?.issuedAt);

  // Start / restart camera (640x480 ideal opens faster and speeds up jsQR frame decoding)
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
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });

        streamRef.current = s;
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
    } catch (err: unknown) {
      console.warn("Camera start error:", err);
      setHasCamera(false);
      const errName = (err as { name?: string })?.name;
      setErrorMessage(
        errName === "NotAllowedError"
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

  // Start camera right after modal paints so opening feels instant
  useEffect(() => {
    if (!open || loading || !issuance || !cameraVisible || allVerified || isAlreadyIssued || stream || isTimedOut) {
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      void startCamera();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [open, loading, issuance, cameraVisible, allVerified, isAlreadyIssued, stream, isTimedOut, startCamera]);

  // 1-minute (60 seconds) auto-close countdown timer
  useEffect(() => {
    if (!open || !cameraVisible || isTimedOut || scanStatus === "success" || allVerified || isAlreadyIssued) return;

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
  }, [open, cameraVisible, isTimedOut, scanStatus, allVerified, isAlreadyIssued, stopCamera]);

  const handleRescan = () => {
    setCameraVisible(true);
    void startCamera();
  };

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

  // Verify and record scan against backend (scans in ANY order)
  const verifyAndRecordScan = async (rawCode: string) => {
    if (scanInFlightRef.current) return;
    const code = parseCodeString(rawCode);

    if (!code) {
      setScanStatus("error");
      setErrorMessage("Error: QR code cannot be found.");
      playBeep(false);
      toast.error("Error: QR code cannot be found.");
      setTimeout(() => setScanStatus("idle"), 1500);
      return;
    }

    const trimmedCode = code.toUpperCase();
    const reservations = issuance?.reservations ?? [];

    const matchingReservation = reservations.find((res) => {
      const resCode = (res.lotCode || "").toUpperCase();
      return resCode === trimmedCode || trimmedCode.includes(resCode) || resCode.includes(trimmedCode);
    });

    if (!matchingReservation) {
      setScanStatus("error");
      setErrorMessage("Error: QR code cannot be found.");
      playBeep(false);
      toast.error("Error: QR code cannot be found.");
      setTimeout(() => setScanStatus("idle"), 1500);
      return;
    }

    if (verifiedLotIds.has(matchingReservation.lotId)) {
      setScanStatus("already_scanned");
      const alreadyMsg = `Already Scanned: ${matchingReservation.itemName} has already been verified and cannot be scanned again.`;
      setErrorMessage(alreadyMsg);
      playBeep(false);
      toast.error(alreadyMsg);
      setTimeout(() => {
        setScanStatus("idle");
      }, 1500);
      return;
    }

    scanInFlightRef.current = true;
    try {
      if (!issuanceId) return;
      const res = await actionResponse(
        productionScanIssuance(issuanceId, {
          qrRaw: rawCode,
          ingredientId: matchingReservation.ingredientId,
          scannedBy: issuance?.issuedBy || "Inventory Manager",
        })
      );

      if (res.data?.success && res.data.verified) {
        const scanPayload = res.data.data;
        const newScan = {
          scanId: scanPayload?.scanId ?? Date.now(),
          ingredientId: scanPayload?.ingredientId ?? matchingReservation.ingredientId,
          itemId: scanPayload?.itemId ?? matchingReservation.itemId,
          lotId: scanPayload?.lotId ?? matchingReservation.lotId,
          lotCode: scanPayload?.lotCode ?? matchingReservation.lotCode,
          scannedAt: scanPayload?.scannedAt ?? new Date().toISOString(),
          scannedBy: scanPayload?.scannedBy ?? (issuance?.issuedBy || "Inventory Manager"),
          isVerified: true,
        };

        setIssuance((prev) => {
          if (!prev) return prev;
          const existingIdx = prev.scans.findIndex((s) => s.lotId === newScan.lotId);
          const nextScans =
            existingIdx >= 0
              ? prev.scans.map((s, idx) => (idx === existingIdx ? newScan : s))
              : [...prev.scans, newScan];
          const updated: MaterialIssuanceDTO = {
            ...prev,
            status: prev.status === "Pending" ? "Scanning" : prev.status,
            scans: nextScans,
          };
          onIssuanceChange?.(updated);
          return updated;
        });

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

        setTimeout(() => {
          setScanStatus("idle");
        }, 600);
      } else {
        setScanStatus("error");
        setErrorMessage("Error: QR code cannot be found.");
        playBeep(false);
        toast.error("Error: QR code cannot be found.");
        setTimeout(() => setScanStatus("idle"), 1500);
      }
    } catch (err: unknown) {
      console.error(err);
      setScanStatus("error");
      setErrorMessage("Error: QR code cannot be found.");
      playBeep(false);
      toast.error("Error: QR code cannot be found.");
      setTimeout(() => setScanStatus("idle"), 1500);
    } finally {
      scanInFlightRef.current = false;
    }
  };

  // Real-time video frame processing (native BarcodeDetector when available, throttled jsQR fallback)
  useEffect(() => {
    if (
      !open ||
      !cameraVisible ||
      !hasCamera ||
      isTimedOut ||
      scanStatus === "success" ||
      scanStatus === "error" ||
      scanStatus === "already_scanned" ||
      allVerified ||
      isAlreadyIssued
    ) {
      return;
    }

    let isScanning = true;
    let lastDecodeAt = 0;
    let detectingNative = false;
    const SCAN_INTERVAL_MS = 120;

    type NativeBarcodeDetector = {
      detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
    };
    const BarcodeDetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => NativeBarcodeDetector;
      }
    ).BarcodeDetector;
    let nativeDetector: NativeBarcodeDetector | null = null;
    if (BarcodeDetectorCtor) {
      try {
        nativeDetector = new BarcodeDetectorCtor({ formats: ["qr_code"] });
      } catch {
        nativeDetector = null;
      }
    }

    const scanTick = (now: number) => {
      if (!isScanning) return;

      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (
        video &&
        video.readyState === video.HAVE_ENOUGH_DATA &&
        !scanInFlightRef.current &&
        now - lastDecodeAt >= SCAN_INTERVAL_MS
      ) {
        const videoWidth = video.videoWidth;
        const videoHeight = video.videoHeight;

        if (videoWidth > 0 && videoHeight > 0) {
          lastDecodeAt = now;

          if (nativeDetector && !detectingNative) {
            detectingNative = true;
            nativeDetector
              .detect(video)
              .then((codes) => {
                if (!isScanning) return;
                const found = codes.find((c) => Boolean(c.rawValue))?.rawValue;
                if (found) {
                  isScanning = false;
                  void verifyAndRecordScan(found);
                }
              })
              .catch(() => {
                // Fall back to jsQR on next frame if native detector fails
                nativeDetector = null;
              })
              .finally(() => {
                detectingNative = false;
              });
          } else if (!nativeDetector && canvas) {
            const scale = videoWidth > 640 ? 640 / videoWidth : 1;
            const width = Math.round(videoWidth * scale);
            const height = Math.round(videoHeight * scale);
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width;
              canvas.height = height;
            }
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, width, height);
              try {
                const imageData = ctx.getImageData(0, 0, width, height);
                const qrResult = jsQR(imageData.data, imageData.width, imageData.height, {
                  inversionAttempts: "attemptBoth",
                });

                if (qrResult && qrResult.data) {
                  isScanning = false;
                  void verifyAndRecordScan(qrResult.data);
                  return;
                }
              } catch {
                // frame processing error ignore
              }
            }
          }
        }
      }

      if (isScanning) {
        animFrameIdRef.current = requestAnimationFrame(scanTick);
      }
    };

    animFrameIdRef.current = requestAnimationFrame(scanTick);

    return () => {
      isScanning = false;
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }
    };
  }, [open, cameraVisible, hasCamera, isTimedOut, scanStatus, allVerified, isAlreadyIssued, issuance]);

  // Final Issue Materials
  const handleIssueMaterials = async () => {
    if (!allVerified && !isAlreadyIssued) {
      toast.error("Please verify all ingredient lots before issuing.");
      return;
    }

    setIssuing(true);
    try {
      if (!issuanceId) return;
      const res = await actionResponse(
        productionIssueMaterials(issuanceId, {
          issuedBy: issuance?.issuedBy || "Inventory Manager",
        })
      );

      if (res.data?.success) {
        toast.success(
          "Materials issued! The batch is now in Production Tracking, waiting for the Head Cook to start it."
        );
        onSuccess(res.data.data);
        onClose();
      } else {
        toast.error(res.data?.message || "Failed to issue materials.");
      }
    } catch (err: unknown) {
      console.error(err);
      const errMsg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(errMsg || "An error occurred during issuance.");
    } finally {
      setIssuing(false);
    }
  };

  if (!issuanceId) return null;

  const displayStatus = isAlreadyIssued ? "Issued" : "Pending";
  const footerAttribution = issuance
    ? isAlreadyIssued && issuedDateLabel
      ? `Issued by ${issuance.issuedBy || "Inventory Manager"} · ${issuedDateLabel}`
      : `Issued by ${issuance.issuedBy || "Inventory Manager"}`
    : "";

  const modalFooter = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="type-caption text-ink-muted">
        {!isAlreadyIssued && isAdmin
          ? "Admin view-only mode (materials issued by IMS Manager)"
          : footerAttribution}
      </span>

      <div className="flex items-center gap-2 ml-auto">
        <ModalCloseButton
          type="button"
          variant="outline"
          fallbackOnClose={() => {
            stopCamera();
            onClose();
          }}
          className="h-9 px-3.5 rounded-control border border-border bg-surface hover:bg-subtle type-label-button text-ink cursor-pointer shadow-none"
        >
          Close
        </ModalCloseButton>

        {!isAlreadyIssued && !isAdmin && (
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
            className={`h-9 px-4 rounded-control type-label-button transition-opacity shadow-none ${
              allVerified
                ? "bg-primary text-on-brand hover:bg-primary-hover cursor-pointer"
                : "bg-primary/45 text-on-brand cursor-not-allowed"
            }`}
          >
            {issuing ? "Issuing..." : "Issue materials"}
          </Button>
        )}
      </div>
    </div>
  );

  const handleRequestClose = () => {
    if (!isAlreadyIssued) {
      setConfirmCloseOpen(true);
      return;
    }
    stopCamera();
    onClose();
  };

  const confirmModals = (
    <>
      {/* Confirm Material Issuance Modal (Unchanged Workflow) */}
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

      {asPage && (
        <ActionConfirmModal
          open={confirmCloseOpen}
          title="Close Material Issuance?"
          subtitle={`Issuance No: ${issuance?.issuanceNumber || "—"} • Request No: ${issuance?.reqNumber || "—"}`}
          description="Your verified QR scans are already saved. You can reopen this issuance anytime to finish scanning and release materials."
          confirmText="Close"
          cancelText="Stay"
          onConfirm={() => {
            setConfirmCloseOpen(false);
            stopCamera();
            onClose();
          }}
          onClose={() => setConfirmCloseOpen(false)}
        />
      )}
    </>
  );

  const mainIssuanceBody = (
    <div className={asPage ? "space-y-5" : "space-y-4.5"}>
      {loading && <ProductionSkeleton />}

      {/* Clean 4-Column Metadata Strip (modal mode only; page mode uses right-hand Summary card) */}
      {!asPage && issuance && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-3.5 border-b border-divider">
          <div className="min-w-0">
            <div className="type-caption text-ink-muted">Product</div>
            <div className="type-body-secondary font-medium text-ink mt-0.5 truncate">
              {issuance.productName}
            </div>
          </div>
          <div className="min-w-0">
            <div className="type-caption text-ink-muted">Recipe</div>
            <div className="type-body-secondary font-medium text-ink mt-0.5 truncate">
              {issuance.recipeName || "—"}
            </div>
          </div>
          <div>
            <div className="type-caption text-ink-muted">Target output</div>
            <div className="type-body-secondary font-medium text-ink mt-0.5 tabular-nums">
              {issuance.requestQuantity} units
            </div>
          </div>
          <div>
            <div className="type-caption text-ink-muted">
              {isAlreadyIssued ? "Issued date" : "Verification"}
            </div>
            <div className="type-body-secondary font-medium text-ink mt-0.5 tabular-nums">
              {isAlreadyIssued ? issuedDateLabel || "—" : `${verifiedCount} of ${totalLots} lots`}
            </div>
          </div>
        </div>
      )}

      {/* QR Code Scanner Panel (Only when NOT issued and NOT all verified) */}
      {!isAlreadyIssued && !allVerified && cameraVisible && (
        <div className={asPage ? "rounded-card border border-border bg-surface p-5 space-y-4" : "rounded-inner border border-border bg-page p-4 space-y-3"}>
          {/* Calm Panel Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="type-label-field text-ink">QR code scanner</div>
              <p className="type-caption text-ink-muted mt-0.5">
                Point camera at Goods &amp; Receiving packaging QR code
              </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleRescan}
                  className="px-2.5 py-1 rounded-control border border-input bg-surface hover:bg-subtle type-caption font-medium text-ink transition-colors cursor-pointer"
                >
                  Rescan
                </button>
                <button
                  type="button"
                  onClick={handleCloseCamera}
                  className="px-2.5 py-1 rounded-control border border-input bg-surface hover:bg-subtle type-caption font-medium text-ink-muted hover:text-ink transition-colors cursor-pointer"
                >
                  Hide
                </button>
              </div>
            </div>

            {/* 2-Column Body: Compact Viewfinder + Last Scanned / Status */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-stretch">
              {/* Left: Compact Viewfinder */}
              <div className="sm:col-span-5 relative aspect-[4/3] rounded-control overflow-hidden bg-[#14111a] border border-input flex items-center justify-center">
                {/* Timed Out Overlay */}
                {isTimedOut && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center text-center p-4 bg-[#14111a]/95 gap-1.5">
                    <AlertCircle className="w-5 h-5 text-white/80" />
                    <p className="type-caption font-medium text-white">Camera timed out</p>
                    <p className="text-[11px] text-white/65">Click Rescan to resume</p>
                  </div>
                )}

                {/* Video Element */}
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${hasCamera && !isTimedOut ? "block" : "hidden"}`}
                />

                {/* Fallback / Loading State */}
                {!isTimedOut && !hasCamera && (
                  <div className="flex flex-col items-center justify-center text-center p-3 gap-1.5 w-full">
                    {cameraLoading ? (
                      <>
                        <Camera className="w-6 h-6 text-white/50" />
                        <p className="type-caption text-white/80">Starting camera...</p>
                      </>
                    ) : (
                      <>
                        <ScanLine className="w-6 h-6 text-white/45" />
                        <p className="type-caption font-medium text-white/85">Camera unavailable</p>
                        <p className="text-[11px] text-white/60 max-w-[180px] leading-tight">
                          {errorMessage || "Connect a camera or enter a lot code below."}
                        </p>
                        {/* Camera-unavailable fallback input (preserved from original workflow) */}
                        <div className="flex items-center gap-1.5 mt-1.5 w-full">
                          <input
                            type="text"
                            placeholder="Lot code..."
                            value={manualLotInput}
                            onChange={(e) => setManualLotInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && manualLotInput.trim()) {
                                e.preventDefault();
                                void verifyAndRecordScan(manualLotInput.trim());
                                setManualLotInput("");
                              }
                            }}
                            className="h-7 px-2 text-xs rounded-control border border-white/20 bg-white/10 text-white placeholder:text-white/50 flex-1 min-w-0 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (manualLotInput.trim()) {
                                void verifyAndRecordScan(manualLotInput.trim());
                                setManualLotInput("");
                              }
                            }}
                            className="h-7 px-2.5 rounded-control bg-primary text-on-brand text-xs font-medium cursor-pointer shrink-0"
                          >
                            Verify
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Clean Dashed Reticle + Countdown */}
                {!isTimedOut && hasCamera && scanStatus === "idle" && (
                  <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center gap-2">
                    <div className="w-20 h-20 rounded-control border border-dashed border-white/50" />
                    <span className="px-2 py-0.5 rounded-pill bg-black/60 text-[11px] font-medium text-white/85 tabular-nums">
                      Camera ready · {timeLeft}s
                    </span>
                  </div>
                )}
              </div>

              {/* Right: Clean Last Scanned Card + Single Pastel Status Notice */}
              <div className="sm:col-span-7 flex flex-col justify-between gap-2.5">
                <div className="rounded-control border border-border bg-surface p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-caption font-medium text-ink-muted">Last scanned</span>
                    {lastScanned && <StatusBadge status="Verified">Verified</StatusBadge>}
                  </div>
                  {lastScanned ? (
                    <div>
                      <div className="type-body font-medium text-ink">{lastScanned.itemName}</div>
                      <div className="type-caption text-ink-muted mt-0.5 tabular-nums">
                        {lastScanned.lotCode} · {lastScanned.reservedQuantity} {lastScanned.uom}
                      </div>
                    </div>
                  ) : (
                    <p className="type-body-secondary text-ink-muted py-1">
                      Ready to scan. Point camera at a packaging QR code.
                    </p>
                  )}
                </div>

                {/* Single Clean Pastel Feedback Notice */}
                {scanStatus === "already_scanned" ? (
                  <div className="rounded-control bg-status-amber-bg text-status-amber-fg px-3 py-2 type-body-secondary flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMessage || "This material has already been verified."}</span>
                  </div>
                ) : scanStatus === "error" ? (
                  <div className="rounded-control bg-status-red-bg text-status-red-fg px-3 py-2 type-body-secondary flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMessage || "Error: QR code cannot be found."}</span>
                  </div>
                ) : scanStatus === "success" ? (
                  <div className="rounded-control bg-status-green-bg text-status-green-fg px-3 py-2 type-body-secondary flex items-start gap-2">
                    <Check className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {lastScanned ? `${lastScanned.itemName} verified.` : "Material verified."}
                    </span>
                  </div>
                ) : isTimedOut ? (
                  <div className="rounded-control bg-status-amber-bg text-status-amber-fg px-3 py-2 type-body-secondary flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>Camera timed out after 60s. Click Rescan to resume.</span>
                  </div>
                ) : (
                  <div className="rounded-control bg-status-blue-bg text-status-blue-fg px-3 py-2 type-body-secondary">
                    {remainingCount} {remainingCount === 1 ? "lot" : "lots"} remaining to scan.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Collapsed Camera Reopen Strip */}
        {!isAlreadyIssued && !allVerified && !cameraVisible && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-control border border-border bg-page">
            <span className="type-body-secondary text-ink-muted">
              QR scanner is hidden — reopen anytime to scan packaging labels.
            </span>
            <Button
              type="button"
              size="sm"
              onClick={handleRescan}
              className="h-8 px-3 rounded-control bg-primary text-on-brand hover:bg-primary-hover type-label-button-sm cursor-pointer shadow-none"
            >
              Open scanner
            </Button>
          </div>
        )}

        {/* All Lots Verified Pastel Callout */}
        {allVerified && !isAlreadyIssued && (
          <div className="rounded-control bg-status-green-bg text-status-green-fg px-3.5 py-2.5 flex items-start gap-2.5 type-body-secondary">
            <Check className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              All {totalLots} reserved ingredient lots are verified. You can now release these materials to Production Tracking.
            </span>
          </div>
        )}

        {/* Issued Confirmation Pastel Callout */}
        {isAlreadyIssued && (
          <div className="rounded-control bg-status-green-bg text-status-green-fg px-3.5 py-2.5 flex items-start gap-2.5 type-body-secondary">
            <Check className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              All {totalLots} reserved ingredient lots were verified and released to Production Tracking
              {issuedDateLabel ? ` on ${issuedDateLabel}` : ""}.
            </span>
          </div>
        )}

        {/* Slim Inline Verification Progress (only when pending) */}
        {!isAlreadyIssued && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between type-caption">
              <span className="font-medium text-ink-strong">Verification progress</span>
              <span className="text-ink-muted tabular-nums">
                {verifiedCount} of {totalLots} lots verified ({progressPct}%)
              </span>
            </div>
            <div className="w-full h-1.5 rounded-pill bg-subtle overflow-hidden">
              <div
                className={`h-full rounded-pill transition-all duration-300 ${
                  allVerified ? "bg-status-green-fg" : "bg-primary"
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Clean Figma Reserved Ingredient Lots Table */}
        <div className={asPage ? "rounded-card border border-border bg-surface p-5 space-y-3" : "space-y-2"}>
          <div className="type-label-field text-ink">Reserved ingredient lots</div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-divider">
                  <th className="pb-2 pr-3 type-table-header text-ink-muted whitespace-nowrap">
                    Ingredient
                  </th>
                  <th className="pb-2 pr-3 type-table-header text-ink-muted whitespace-nowrap">
                    Lot ID
                  </th>
                  <th className="pb-2 pr-3 type-table-header text-ink-muted text-right whitespace-nowrap">
                    Reserved qty
                  </th>
                  {hasExpiryDates && (
                    <th className="pb-2 pr-3 type-table-header text-ink-muted whitespace-nowrap">
                      Best before
                    </th>
                  )}
                  <th className="pb-2 pl-2 type-table-header text-ink-muted text-right whitespace-nowrap">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {issuance?.reservations?.map((res) => {
                  const isVerified = verifiedLotIds.has(res.lotId);
                  const isJustVerified = lastScanned?.lotCode === res.lotCode;

                  return (
                    <tr
                      key={res.reservationId}
                      className={`transition-colors ${
                        isJustVerified ? "bg-status-green-bg/35" : "hover:bg-page/70"
                      }`}
                    >
                      {/* Ingredient + Supply Code */}
                      <td className="py-2.5 pr-3">
                        <div className="type-body font-medium text-ink leading-5">
                          {res.itemName}
                        </div>
                        {res.itemCode && (
                          <div className="type-caption text-ink-muted mt-0.5">
                            {res.itemCode}
                          </div>
                        )}
                      </td>

                      {/* Purple Lot ID (clickable to verify when unverified, matching existing behavior) */}
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => !isVerified && !isAlreadyIssued && void verifyAndRecordScan(res.lotCode)}
                          disabled={isVerified || isAlreadyIssued}
                          title={isVerified || isAlreadyIssued ? "Verified" : "Click to verify lot"}
                          className={`type-table-id text-primary tabular-nums ${
                            isVerified || isAlreadyIssued
                              ? "cursor-default"
                              : "cursor-pointer hover:underline"
                          }`}
                        >
                          {res.lotCode}
                        </button>
                      </td>

                      {/* Reserved Quantity */}
                      <td className="py-2.5 pr-3 type-body text-ink text-right whitespace-nowrap tabular-nums">
                        {res.reservedQuantity}
                      </td>

                      {/* Best Before */}
                      {hasExpiryDates && (
                        <td className="py-2.5 pr-3 type-body-secondary text-ink-muted whitespace-nowrap">
                          {formatShortDate(res.expiryDate) || "No expiry"}
                        </td>
                      )}

                      {/* Status Pill */}
                      <td className="py-2.5 pl-2 text-right whitespace-nowrap">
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
                    <td
                      colSpan={hasExpiryDates ? 5 : 4}
                      className="py-8 text-center type-caption text-ink-muted"
                    >
                      No material reservations recorded for this issuance.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
  );

  if (asPage) {
    if (!open) return null;

    return (
      <div className="space-y-5 animate-page-in">
        {/* Hidden canvas for jsQR analysis */}
        <canvas ref={canvasRef} className="hidden" />

        {/* Page Header (no Back link, matching Production Requests) */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="type-page-title text-ink">
                {issuance?.issuanceNumber || "Material Issuance"}
              </h2>
              {issuance && <StatusBadge status={displayStatus} />}
            </div>
            <p className="mt-1 type-body text-ink-muted">
              {issuance
                ? `${issuance.reqNumber} · ${issuance.productName} · ${issuance.requestQuantity} units`
                : "Loading issuance details..."}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={handleRequestClose}
              className="h-9 px-3.5 rounded-control border border-border bg-surface hover:bg-subtle type-label-button text-ink cursor-pointer shadow-none"
            >
              Close
            </Button>

            {!isAlreadyIssued && !isAdmin && (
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
                className={`h-9 px-4 rounded-control type-label-button transition-opacity shadow-none ${
                  allVerified
                    ? "bg-primary text-on-brand hover:bg-primary-hover cursor-pointer"
                    : "bg-primary/45 text-on-brand cursor-not-allowed"
                }`}
              >
                {issuing ? "Issuing..." : "Issue materials"}
              </Button>
            )}
          </div>
        </div>

        {/* 2-Column Layout: Scanner + Reserved Lots (Left) & Issuance Summary (Right) */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-8 min-w-0">{mainIssuanceBody}</div>

          <div className="xl:col-span-4 min-w-0">
            <div className="rounded-card border border-border bg-surface p-5 space-y-4">
              <div className="type-label-field text-ink">Issuance summary</div>

              <dl className="space-y-2.5 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Issuance No.</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {issuance?.issuanceNumber || "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Request No.</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {issuance?.reqNumber || "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Product</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right">
                    {issuance?.productName || "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Recipe</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right">
                    {issuance?.recipeName || "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Target output</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {issuance ? `${issuance.requestQuantity} units` : "—"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Status</dt>
                  <dd className="text-right">
                    <StatusBadge status={displayStatus} />
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Verification</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                    {isAlreadyIssued ? `${totalLots} of ${totalLots} lots` : `${verifiedCount} of ${totalLots} lots`}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="type-caption text-ink-muted">Issued by</dt>
                  <dd className="type-body-secondary font-medium text-ink text-right">
                    {issuance?.issuedBy || "Inventory Manager"}
                  </dd>
                </div>
                {isAlreadyIssued && issuedDateLabel && (
                  <div className="flex items-start justify-between gap-3">
                    <dt className="type-caption text-ink-muted">Issued date</dt>
                    <dd className="type-body-secondary font-medium text-ink text-right tabular-nums">
                      {issuedDateLabel}
                    </dd>
                  </div>
                )}
              </dl>

              <div className="pt-3 border-t border-divider type-caption text-ink-muted">
                {!isAlreadyIssued && isAdmin
                  ? "Admin view-only mode (materials are verified and issued by the IMS Manager)."
                  : isAlreadyIssued
                    ? "Materials have been released and this batch is now in Production Tracking."
                    : "Scan all reserved ingredient lot QR codes to enable releasing materials to Production Tracking."}
              </div>
            </div>
          </div>
        </div>

        {confirmModals}
      </div>
    );
  }

  return (
    <ModalWrapper
      open={open}
      title={issuance?.issuanceNumber || "Material Issuance"}
      titleBadge={issuance ? <StatusBadge status={displayStatus} /> : undefined}
      subtitle={
        issuance
          ? `${issuance.reqNumber} · ${issuance.productName} · ${issuance.requestQuantity} units`
          : "Loading issuance details..."
      }
      onClose={() => {
        stopCamera();
        onClose();
      }}
      maxWidthPx={680}
      confirmOnClose={!isAlreadyIssued}
      footer={modalFooter}
    >
      {/* Hidden canvas for jsQR analysis */}
      <canvas ref={canvasRef} className="hidden" />

      {mainIssuanceBody}

      {confirmModals}
    </ModalWrapper>
  );
}

export function MaterialIssuanceView(props: Omit<MaterialIssuanceModalProps, "asPage">) {
  return <MaterialIssuanceModal {...props} asPage />;
}
