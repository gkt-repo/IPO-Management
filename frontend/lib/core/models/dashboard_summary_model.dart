import 'pan_model.dart';

class PanSummaryModel {
  final String panId;
  final String? label;
  final String panMasked;
  final int allottedCount;
  final int notAllottedCount;
  final int pendingCount;
  final DateTime? lastScanAt;

  PanSummaryModel({
    required this.panId,
    this.label,
    required this.panMasked,
    required this.allottedCount,
    this.notAllottedCount = 0,
    required this.pendingCount,
    this.lastScanAt,
  });

  factory PanSummaryModel.fromJson(Map<String, dynamic> json) {
    return PanSummaryModel(
      panId: json['panId'] as String,
      label: json['label'] as String?,
      panMasked: json['panMasked'] as String? ?? '**********',
      allottedCount: (json['allottedCount'] as num?)?.toInt() ?? 0,
      notAllottedCount: (json['notAllottedCount'] as num?)?.toInt() ?? 0,
      pendingCount: (json['pendingCount'] as num?)?.toInt() ?? 0,
      lastScanAt: json['lastScanAt'] != null
          ? DateTime.tryParse(json['lastScanAt'] as String)
          : null,
    );
  }
}

class DashboardSummaryModel {
  final bool hasPan;
  final int panCount;
  final String? selectedPanId;
  final String? maskedPan;
  final List<SavedPanModel> pans;
  final List<PanSummaryModel> panSummaries;
  final int allottedCount;
  final int notAllottedCount;
  final int pendingCount;
  final int lookupFailedCount;
  final int notSupportedCount;
  final int totalCount;
  final DateTime? lastScanAt;
  final ActiveJobModel? activeJob;

  DashboardSummaryModel({
    required this.hasPan,
    this.panCount = 0,
    this.selectedPanId,
    this.maskedPan,
    this.pans = const [],
    this.panSummaries = const [],
    required this.allottedCount,
    required this.notAllottedCount,
    required this.pendingCount,
    required this.lookupFailedCount,
    required this.notSupportedCount,
    required this.totalCount,
    this.lastScanAt,
    this.activeJob,
  });

  PanSummaryModel? _summaryFor(String panId) {
    for (final s in panSummaries) {
      if (s.panId == panId) return s;
    }
    return null;
  }

  int allottedCountFor(String? panId) =>
      panId == null ? allottedCount : (_summaryFor(panId)?.allottedCount ?? 0);

  int notAllottedCountFor(String? panId) => panId == null
      ? notAllottedCount
      : (_summaryFor(panId)?.notAllottedCount ?? 0);

  int pendingCountFor(String? panId) =>
      panId == null ? pendingCount : (_summaryFor(panId)?.pendingCount ?? 0);

  DateTime? lastScanAtFor(String? panId) =>
      panId == null ? lastScanAt : _summaryFor(panId)?.lastScanAt;

  factory DashboardSummaryModel.fromJson(Map<String, dynamic> json) {
    final counts = json['counts'] as Map<String, dynamic>? ?? {};
    final pansJson = json['pans'] as List? ?? [];
    final summariesJson = json['panSummaries'] as List? ?? [];
    final pans = pansJson
        .map((p) => SavedPanModel.fromJson(p as Map<String, dynamic>))
        .toList();
    final panSummaries = summariesJson
        .map((s) => PanSummaryModel.fromJson(s as Map<String, dynamic>))
        .toList();

    return DashboardSummaryModel(
      hasPan: json['hasPan'] as bool? ?? pans.isNotEmpty,
      panCount: (json['panCount'] as num?)?.toInt() ?? pans.length,
      selectedPanId: json['selectedPanId'] as String?,
      maskedPan: json['maskedPan'] as String?,
      pans: pans,
      panSummaries: panSummaries,
      allottedCount: (counts['allotted'] as num?)?.toInt() ?? 0,
      notAllottedCount: (counts['notAllotted'] as num?)?.toInt() ?? 0,
      pendingCount: (counts['pending'] as num?)?.toInt() ?? 0,
      lookupFailedCount: (counts['lookupFailed'] as num?)?.toInt() ?? 0,
      notSupportedCount: (counts['notSupported'] as num?)?.toInt() ?? 0,
      totalCount: (counts['total'] as num?)?.toInt() ?? 0,
      lastScanAt: json['lastScanAt'] != null
          ? DateTime.tryParse(json['lastScanAt'])
          : null,
      activeJob: json['activeJob'] != null
          ? ActiveJobModel.fromJson(json['activeJob'] as Map<String, dynamic>)
          : null,
    );
  }
}

class ActiveJobModel {
  final String id;
  final String status;
  final int totalIpos;
  final int processedIpos;
  final DateTime? startedAt;

  ActiveJobModel({
    required this.id,
    required this.status,
    required this.totalIpos,
    required this.processedIpos,
    this.startedAt,
  });

  factory ActiveJobModel.fromJson(Map<String, dynamic> json) {
    return ActiveJobModel(
      id: json['id'] as String,
      status: json['status'] as String? ?? 'IN_PROGRESS',
      totalIpos: (json['totalIpos'] as num?)?.toInt() ?? 0,
      processedIpos: (json['processedIpos'] as num?)?.toInt() ?? 0,
      startedAt: json['startedAt'] != null
          ? DateTime.tryParse(json['startedAt'])
          : null,
    );
  }
}
