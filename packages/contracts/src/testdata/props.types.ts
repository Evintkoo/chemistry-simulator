// Compile-time check of the component prop types: tsc fails if a name disappears or a required field turns optional.
import type * as p from "../index.ts";

export type Names = [
  p.ButtonProps,
  p.IconButtonProps,
  p.InputProps,
  p.NumericInputProps,
  p.Option,
  p.SelectProps,
  p.CheckboxProps,
  p.RadioProps,
  p.SliderProps,
  p.BadgeProps,
  p.ProgressProps,
  p.UnitTextProps,
  p.FormFieldProps,
  p.QuantityFieldProps,
  p.ParameterRowProps,
  p.ValidityState,
  p.MetricValueProps,
  p.ValidityBadgeProps,
  p.RunStatusProps,
  p.FileDropzoneProps,
  p.ResourceEstimateCardProps,
  p.NetworkStatusProps,
  p.SaveStateProps,
  p.EmptyStateProps,
  p.ErrorNoticeProps,
  p.ConfirmActionProps,
  p.PaginationProps,
  p.SearchFilterProps,
  p.ChartLegendProps,
  p.ViewportToolbarProps,
  p.SelectionMeasurementProps,
  p.Column,
  p.SeriesTable,
  p.ScientificChartProps,
  p.ResultsTableProps,
  p.Mesh,
  p.Atom,
  p.ViewScene,
  p.ViewportProps,
  p.RowEdit,
  p.GeometryTableProps,
  p.StructureEditorProps,
  p.ExperimentFormProps,
  p.ModelCapabilityPickerProps,
  p.ExecutionMonitorProps,
  p.DiagnosticsPanelProps,
  p.ComparePanelProps,
  p.ProvenancePanelProps,
  p.ExportDialogProps,
  p.ShellNavProps,
  p.ProjectListProps,
  p.RunQueueProps,
  p.SettingsPanelProps,
  p.ReferencePanelProps,
  p.ScientificStudyPanelProps,
  p.DomainInspectorProps,
  p.WorkbenchShellProps,
  p.EditorTemplateProps,
  p.RunTemplateProps,
];

const node = null;

export const metric: p.MetricValueProps = { label: "Energy", value: -1, unit: "Eh", status: "accepted" };
export const settings: p.SettingsPanelProps = { preferences: node, storage: node, retention: node, diagnostics: node };
export const viewport: p.ViewportProps = {
  label: "Structure",
  scene: { atoms: [{ id: 1, position: [0, 0, 0], species: "H", colorIndex: 0, radius: 0.5 }], cell: null, unit: "bohr" },
  selectedIds: [],
  onSelect: () => undefined,
};

// @ts-expect-error status is required
export const noStatus: p.MetricValueProps = { label: "Energy", value: -1, unit: "Eh" };
// @ts-expect-error value is required (null means indeterminate)
export const noValue: p.ProgressProps = { label: "Run" };
