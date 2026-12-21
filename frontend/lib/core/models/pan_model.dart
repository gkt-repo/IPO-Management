class SavedPanModel {
  final String id;
  final String? label;
  final String panMasked;
  final bool consentGiven;
  final DateTime? consentTimestamp;
  final DateTime? createdAt;
  final DateTime? updatedAt;
  final int checksCount;

  SavedPanModel({
    required this.id,
    this.label,
    required this.panMasked,
    required this.consentGiven,
    this.consentTimestamp,
    this.createdAt,
    this.updatedAt,
    this.checksCount = 0,
  });

  String get shortLabel =>
      (label != null && label!.trim().isNotEmpty) ? label!.trim() : panMasked;

  String get displayName => (label != null && label!.trim().isNotEmpty)
      ? '${label!.trim()} ($panMasked)'
      : panMasked;

  factory SavedPanModel.fromJson(Map<String, dynamic> json) {
    final countMap = json['_count'] as Map<String, dynamic>?;
    return SavedPanModel(
      id: json['id'] as String,
      label: json['label'] as String?,
      panMasked:
          (json['panMasked'] ?? json['masked']) as String? ?? '**********',
      consentGiven: json['consentGiven'] as bool? ?? true,
      consentTimestamp: json['consentTimestamp'] != null
          ? DateTime.tryParse(json['consentTimestamp'] as String)
          : null,
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'] as String)
          : null,
      updatedAt: json['updatedAt'] != null
          ? DateTime.tryParse(json['updatedAt'] as String)
          : null,
      checksCount: (countMap?['checks'] as num?)?.toInt() ?? 0,
    );
  }
}
