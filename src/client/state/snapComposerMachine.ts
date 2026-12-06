// src/client/state/snapComposerMachine.ts
// Deterministic "Photo + Bolo" & Math-Mismatch Snap-to-Khata State Machine (Section 8.3)

import type { SnapAnalyzeResponseDto, StockStagingDto } from '@shared/contracts';

export type SnapComposerState =
  | { phase: 'IDLE' }
  | { phase: 'CAMERA_ACTIVE' }
  | { phase: 'PHOTO_CAPTURED_HOLD_MIC_READY'; rawFile: File | Blob; previewUrl: string }
  | { phase: 'RECORDING_3S_CONTEXT'; rawFile: File | Blob; previewUrl: string; rmsDb: number }
  | { phase: 'COMPRESSING_IMAGE'; previewUrl: string }
  | { phase: 'UPLOADING_MULTIMODAL'; previewUrl: string }
  | { phase: 'MATH_MISMATCH_SHEET'; analysis: SnapAnalyzeResponseDto }
  | { phase: 'STOCK_IN_VERIFY_SHEET'; staging: StockStagingDto; analysis: SnapAnalyzeResponseDto }
  | { phase: 'COMMITTED' };

export type SnapComposerEvent =
  | { type: 'OPEN_CAMERA' }
  | { type: 'PHOTO_SELECTED'; file: File | Blob; previewUrl: string }
  | { type: 'START_VOICE_CONTEXT' }
  | { type: 'VOICE_CONTEXT_RMS'; rmsDb: number }
  | { type: 'START_COMPRESSION' }
  | { type: 'START_UPLOAD' }
  | { type: 'ANALYZE_SUCCEEDED'; analysis: SnapAnalyzeResponseDto }
  | { type: 'ANALYZE_FAILED'; file: File | Blob; previewUrl: string }
  | { type: 'MARK_COMMITTED' }
  | { type: 'CLOSE_RESET' };

export function transitionSnapComposer(
  state: SnapComposerState,
  event: SnapComposerEvent
): SnapComposerState {
  switch (event.type) {
    case 'OPEN_CAMERA':
      return { phase: 'CAMERA_ACTIVE' };

    case 'PHOTO_SELECTED':
      return {
        phase: 'PHOTO_CAPTURED_HOLD_MIC_READY',
        rawFile: event.file,
        previewUrl: event.previewUrl,
      };

    case 'START_VOICE_CONTEXT':
      if (state.phase !== 'PHOTO_CAPTURED_HOLD_MIC_READY') return state;
      return {
        phase: 'RECORDING_3S_CONTEXT',
        rawFile: state.rawFile,
        previewUrl: state.previewUrl,
        rmsDb: -48,
      };

    case 'VOICE_CONTEXT_RMS':
      if (state.phase !== 'RECORDING_3S_CONTEXT') return state;
      return { ...state, rmsDb: event.rmsDb };

    case 'START_COMPRESSION':
      if (
        state.phase !== 'PHOTO_CAPTURED_HOLD_MIC_READY' &&
        state.phase !== 'RECORDING_3S_CONTEXT'
      ) {
        return state;
      }
      return { phase: 'COMPRESSING_IMAGE', previewUrl: state.previewUrl };

    case 'START_UPLOAD':
      if (state.phase !== 'COMPRESSING_IMAGE') return state;
      return { phase: 'UPLOADING_MULTIMODAL', previewUrl: state.previewUrl };

    case 'ANALYZE_SUCCEEDED':
      if (event.analysis.documentRole === 'SUPPLIER_STOCK_IN' && event.analysis.stagingRecord) {
        return {
          phase: 'STOCK_IN_VERIFY_SHEET',
          staging: event.analysis.stagingRecord,
          analysis: event.analysis,
        };
      }
      return {
        phase: 'MATH_MISMATCH_SHEET',
        analysis: event.analysis,
      };

    case 'ANALYZE_FAILED':
      return {
        phase: 'PHOTO_CAPTURED_HOLD_MIC_READY',
        rawFile: event.file,
        previewUrl: event.previewUrl,
      };

    case 'MARK_COMMITTED':
      return { phase: 'COMMITTED' };

    case 'CLOSE_RESET':
      return { phase: 'IDLE' };

    default:
      return state;
  }
}
