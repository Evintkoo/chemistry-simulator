// Component prop types shared by plans 05, 07 and 08. Types only.
import type { MutableRefObject, ReactNode } from "react";
import type { AttemptState, CapabilitiesResponse, Edition, ExportResponse, Issue, ProjectSummary, Validity } from "./api.ts";

// atoms (DS-A01, DS-A02)
export type ButtonProps = { readonly variant: "primary"|"secondary"|"danger"|"ghost"; readonly size?: "sm"|"md"; readonly busy?: boolean; readonly disabled?: boolean; readonly disabledReason?: string; readonly type?: "button"|"submit"; onPress(): void; readonly children: ReactNode };
export type IconButtonProps = Omit<ButtonProps,"children"> & { readonly label: string; readonly icon: ReactNode };
export type InputProps = { readonly id: string; readonly value: string; onChange(v: string): void; readonly disabled?: boolean; readonly readOnly?: boolean; readonly invalid?: boolean; readonly describedBy?: string };
export type NumericInputProps = Omit<InputProps,"value"|"onChange"> & { readonly rawValue: string; readonly min?: number; readonly max?: number; readonly step?: number; onChange(raw: string): void };
export type Option = { readonly value: string; readonly label: string; readonly disabled?: boolean };
export type SelectProps = InputProps & { readonly options: readonly Option[] };
export type CheckboxProps = { readonly id: string; readonly label: string; readonly checked: boolean; onChange(v: boolean): void; readonly disabled?: boolean };
export type RadioProps = { readonly name: string; readonly legend: string; readonly value: string; readonly options: readonly Option[]; onChange(v: string): void };
export type SliderProps = { readonly id: string; readonly label: string; readonly value: number; readonly min: number; readonly max: number; readonly step: number; readonly valueText: string; onChange(v: number): void };
export type BadgeProps = { readonly tone: "neutral"|"success"|"warning"|"danger"|"info"; readonly text: string; readonly icon?: ReactNode };
export type ProgressProps = { readonly label: string; readonly value: number | null };                 // null = indeterminate
export type UnitTextProps = { readonly value: number | null; readonly unit: string; readonly precision?: number };
// molecules (DS-M01 to DS-M03)
export type FormFieldProps = { readonly id: string; readonly label: string; readonly help?: string; readonly error?: string; children(a: { readonly id: string; readonly describedBy: string; readonly invalid: boolean }): ReactNode };
export type QuantityFieldProps = { readonly id: string; readonly label: string; readonly help?: string; readonly raw: string; readonly unit: string; readonly allowedUnits: readonly string[]; readonly errors: readonly string[]; readonly min?: number; readonly max?: number; readonly readOnly?: boolean; onChange(raw: string): void; onUnitChange(unit: string): void };
export type ParameterRowProps = { readonly label: string; readonly children: ReactNode };
export type ValidityState = "accepted"|"partial"|"invalid"|"nonconverged"|"unavailable";
export type MetricValueProps = { readonly label: string; readonly value: number | null; readonly unit: string; readonly precision?: number; readonly status: ValidityState };
export type ValidityBadgeProps = { readonly status: ValidityState };
export type RunStatusProps = { readonly state: AttemptState; readonly phase: string | null; readonly progress: number | null };
export type FileDropzoneProps = { readonly accept: readonly string[]; readonly maxBytes: number; readonly disabled?: boolean; onFile(f: File): void; onReject(r: "too_large"|"wrong_type"|"multiple"): void };
export type ResourceEstimateCardProps = { readonly loading: boolean; readonly estimate: readonly { readonly label: string; readonly value: number; readonly unit: string; readonly limit?: number }[] | null; readonly warnings: readonly string[] };
export type NetworkStatusProps = { readonly status: "live"|"polling"|"stale"|"offline"; readonly lastConfirmedAt: number | null };
export type SaveStateProps = { readonly state: "saved"|"unsaved"|"saving"|"conflict"|"failed"; onReload?(): void };
export type EmptyStateProps = { readonly title: string; readonly body: string; readonly action?: ReactNode };
export type ErrorNoticeProps = { readonly title: string; readonly code: string; readonly traceId: string | null; readonly issues?: readonly Issue[]; onRetry?(): void };
export type ConfirmActionProps = { readonly label: string; readonly title: string; readonly body: string; readonly disabled?: boolean; readonly disabledReason?: string; onConfirm(): void };
export type PaginationProps = { readonly hasPrevious: boolean; readonly hasNext: boolean; onPrevious(): void; onNext(): void };
export type SearchFilterProps = { readonly query: string; readonly filters: readonly { readonly id: string; readonly label: string; readonly value: string; readonly options: readonly Option[] }[]; onQuery(q: string): void; onFilter(id: string, v: string): void };
export type ChartLegendProps = { readonly items: readonly { readonly id: string; readonly label: string; readonly color: string; readonly visible: boolean }[]; onToggle(id: string): void };
export type ViewportToolbarProps = { readonly actions: readonly { readonly id: string; readonly label: string; readonly icon: ReactNode; readonly pressed?: boolean; readonly disabled?: boolean }[]; onAction(id: string): void };
export type SelectionMeasurementProps = { readonly selectedIds: readonly number[]; readonly distance: { readonly value: number; readonly unit: string } | null };
// science (ui-science: DS-O01, DS-O04)
export type Column = { readonly id: string; readonly label: string; readonly unit: string; readonly values: Float64Array | readonly (number|null)[] };
export type SeriesTable = { readonly x: Column; readonly y: readonly Column[] };                       // equal lengths
export type ScientificChartProps = { readonly title: string; readonly table: SeriesTable; readonly validity: ValidityState; readonly limitations: readonly string[]; onDownloadCsv(csv: string): void; onDownloadPng?(png: Blob): void };
export type ResultsTableProps = { readonly caption: string; readonly table: SeriesTable; readonly validity: ValidityState; onDownloadCsv(csv: string): void };
export type Mesh = { readonly positions: Float32Array; readonly normals: Float32Array; readonly indices: Uint32Array };
export type Atom = { readonly id: number; readonly position: [number,number,number]; readonly species: string; readonly colorIndex: number; readonly radius: number };
export type ViewScene = { readonly atoms: readonly Atom[]; readonly cell: [[number,number,number],[number,number,number],[number,number,number]] | null; readonly unit: string;
  readonly meshes?: readonly { readonly id: string; readonly mesh: Mesh; readonly color: string; readonly label: string }[] };
export type ViewportProps = { readonly label: string; readonly scene: ViewScene; readonly selectedIds: readonly number[]; onSelect(ids: readonly number[]): void; onRendered?(): void; readonly captureRef?: MutableRefObject<(() => Promise<Blob>) | null> };
export type RowEdit = { readonly id: number; readonly field: "species"|"x"|"y"|"z"; readonly raw: string };
export type GeometryTableProps = { readonly rows: readonly { readonly id: number; readonly species: string; readonly raw: [string,string,string] }[]; readonly unit: string; readonly readOnly: boolean; readonly errors: Readonly<Record<string,string>>; readonly selectedIds: readonly number[]; onSelect(ids: readonly number[]): void; onEdit(e: RowEdit): void };
export type StructureEditorProps = ViewportProps & GeometryTableProps & { readonly saveState: SaveStateProps["state"]; readonly canUndo: boolean; readonly canRedo: boolean; onUndo(): void; onRedo(): void; onSave(): void; onReload(): void; readonly inspector?: ReactNode };
// organisms (DS-O02, O03, O05)
export type ExperimentFormProps = { readonly sections: readonly { readonly id: string; readonly title: string; readonly advanced?: boolean; readonly content: ReactNode }[]; readonly issues: readonly Issue[]; readonly estimate: ResourceEstimateCardProps; readonly submitting: boolean; readonly blockedReason: string | null; onSubmit(): void };
export type ModelCapabilityPickerProps = { readonly options: readonly (Option & { readonly reason?: string })[]; readonly value: string; onChange(v: string): void };
export type ExecutionMonitorProps = { readonly state: AttemptState; readonly phase: string | null; readonly progress: number | null; readonly lastMetrics: readonly { readonly label: string; readonly value: number | null; readonly unit: string }[];
  readonly events: readonly { readonly seq: number; readonly text: string }[]; readonly network: NetworkStatusProps; readonly canCancel: boolean; readonly canRetry: boolean; readonly canResume: boolean; readonly denyReason: string | null; onCancel(): void; onRetry(): void; onResume(): void };
export type DiagnosticsPanelProps = { readonly warnings: readonly { readonly code: string; readonly message: string }[]; readonly errorCode: string | null; readonly limitations: readonly string[] };
export type ComparePanelProps = { readonly candidates: readonly { readonly id: string; readonly label: string; readonly validity: ValidityState; readonly selected: boolean }[]; readonly incompatible: readonly { readonly code: string; readonly message: string }[]; onToggle(id: string): void; onCompare(): void; readonly children?: ReactNode };
export type ProvenancePanelProps = { readonly entries: readonly { readonly label: string; readonly value: string; readonly copyable?: boolean }[]; readonly artifacts: readonly { readonly name: string; readonly bytes: number; readonly sha256: string; readonly href: string }[] };
export type ExportDialogProps = { readonly open: boolean; readonly attempts: readonly { readonly id: string; readonly label: string; readonly selected: boolean }[]; readonly status: ExportResponse["state"] | "idle"; readonly sha256: string | null; readonly href: string | null; onToggle(id: string): void; onStart(): void; onClose(): void };
export type ShellNavProps = { readonly edition: Edition | null; readonly items: readonly { readonly label: string; readonly href: string; readonly current: boolean }[]; onEditionChange(e: Edition): void };
export type ProjectListProps = { readonly items: readonly ProjectSummary[]; readonly retentionDays: number; onOpen(id: string): void; onRename(id: string, name: string): void; onDuplicate(id: string): void; onArchive(id: string, archived: boolean): void; onDelete(id: string): void; onRestore(id: string): void };
export type RunQueueProps = { readonly rows: readonly { readonly attemptId: string; readonly projectName: string; readonly edition: Edition; readonly action: string; readonly state: AttemptState; readonly progress: number | null; readonly createdAt: string; readonly canCancel: boolean; readonly canRetry: boolean; readonly canResume: boolean }[];
  onOpen(attemptId: string): void; onCancel(attemptId: string): void; onRetry(attemptId: string): void; onResume(attemptId: string): void };
export type SettingsPanelProps = { readonly preferences: ReactNode; readonly storage: ReactNode; readonly retention: ReactNode; readonly diagnostics: ReactNode };
export type ReferencePanelProps = { readonly entries: readonly (CapabilitiesResponse["references"][number] & { readonly current: boolean })[]; readonly replay: { readonly href: string; readonly label: string } | null; onStartTutorial(): void };
export type ScientificStudyPanelProps = { readonly title: string; readonly statisticNote?: string; readonly excluded: number; readonly filter: AttemptState | "all"; readonly canRetry: boolean;
  readonly points: readonly { readonly index: number; readonly label: string; readonly state: AttemptState; readonly validity: Validity | null; readonly href: string }[]; onFilter(f: AttemptState | "all"): void; onRetry(index: number): void; readonly children?: ReactNode };
export type DomainInspectorProps = { readonly title: string; readonly limits: readonly string[]; readonly sections: readonly { readonly id: string; readonly title: string; readonly rows: readonly { readonly label: string; readonly value: string; readonly unit?: string }[] }[] };
// templates (DS-T01)
export type WorkbenchShellProps = { readonly edition: Edition | null; readonly topBar: { readonly breadcrumb: ReactNode; readonly queueState: ReactNode }; readonly nav: ReactNode; readonly inspector?: { readonly title: string; readonly content: ReactNode }; readonly bottom?: { readonly title: string; readonly content: ReactNode }; readonly children: ReactNode };
export type EditorTemplateProps = { readonly heading: string; readonly toolbar: ReactNode; readonly viewport: ReactNode; readonly table: ReactNode };
export type RunTemplateProps = { readonly heading: string; readonly status: ReactNode; readonly views: readonly { readonly id: string; readonly label: string; readonly content: ReactNode }[]; readonly view: string; onView(id: string): void };
