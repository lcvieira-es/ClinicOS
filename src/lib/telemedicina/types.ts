import "server-only";

export type TelemedicineSessionStatus =
  | 'agendada'
  | 'sala_espera'
  | 'em_andamento'
  | 'concluida'
  | 'cancelada'
  | 'nao_compareceu'
  | 'erro';

export interface TelemedicineSessionRow {
  id: string;
  clinic_id: string;
  appointment_id: string;
  unit_id: string;
  patient_id: string;
  professional_id: string;
  room_name: string;
  status: TelemedicineSessionStatus;
  scheduled_start: string;
  scheduled_end: string;
  started_at: string | null;
  ended_at: string | null;
  duration_seconds: number | null;
  patient_joined_at: string | null;
  professional_joined_at: string | null;
  recording_status: string;
  consent_captured_at: string | null;
  notes: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
  patient_name: string;
  professional_name: string;
  unit_name: string;
  appointment_status: string;
  appointment_type: string;
}

export interface TelemedicineSettings {
  clinic_id: string;
  enabled: boolean;
  provider: string;
  livekit_url: string | null;
  recording_enabled: boolean;
  waiting_room_enabled: boolean;
  consent_required: boolean;
  max_participants: number;
  default_room_duration_min: number;
}
