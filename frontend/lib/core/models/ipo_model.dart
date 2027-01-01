enum IpoLifecycle { open, closed, upcoming, unknown }

extension IpoLifecycleLabel on IpoLifecycle {
  String get label => switch (this) {
    IpoLifecycle.open => 'Open',
    IpoLifecycle.closed => 'Closed',
    IpoLifecycle.upcoming => 'Upcoming',
    IpoLifecycle.unknown => 'Dates unavailable',
  };
}

DateTime? parseScheduleDate(String? value) {
  if (value == null) return null;
  // A date without a zone is a calendar date, never the device's midnight.
  if (RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(value)) {
    return DateTime.tryParse('${value}T00:00:00Z');
  }
  return DateTime.tryParse(value);
}

// UTC-midnight values represent Indian calendar dates in the legacy API.
DateTime? biddingTime(DateTime? date, int hour) {
  if (date == null) return null;
  final utc = !date.isUtc && date.hour == 0 && date.minute == 0 && date.second == 0 && date.millisecond == 0
      ? DateTime.utc(date.year, date.month, date.day)
      : date.toUtc();
  if (utc.hour != 0 ||
      utc.minute != 0 ||
      utc.second != 0 ||
      utc.millisecond != 0) {
    return utc;
  }
  return utc.add(Duration(minutes: hour * 60 - 330));
}

DateTime inIndia(DateTime time) =>
    time.toUtc().add(const Duration(minutes: 330));

enum AllotmentStatusEnum {
  allotted,
  notAllotted,
  pending,
  lookupFailed,
  notSupported,
  notApplied,
}

AllotmentStatusEnum parseAllotmentStatus(String? status) {
  switch ((status ?? '').toUpperCase()) {
    case 'ALLOTTED':
      return AllotmentStatusEnum.allotted;
    case 'NOT_ALLOTTED':
      return AllotmentStatusEnum.notAllotted;
    case 'LOOKUP_FAILED':
      return AllotmentStatusEnum.lookupFailed;
    case 'NOT_SUPPORTED':
      return AllotmentStatusEnum.notSupported;
    case 'NOT_APPLIED':
      return AllotmentStatusEnum.notApplied;
    case 'PENDING':
    default:
      return AllotmentStatusEnum.pending;
  }
}

String allotmentStatusLabel(AllotmentStatusEnum status) {
  switch (status) {
    case AllotmentStatusEnum.allotted:
      return 'Allotted';
    case AllotmentStatusEnum.notAllotted:
      return 'Not Allotted';
    case AllotmentStatusEnum.pending:
      return 'Pending';
    case AllotmentStatusEnum.lookupFailed:
      return 'Lookup Failed';
    case AllotmentStatusEnum.notSupported:
      return 'Not Supported';
    case AllotmentStatusEnum.notApplied:
      return 'Not Applied';
  }
}

class PanIpoCheckModel {
  final String panId;
  final String? label;
  final String panMasked;
  final bool hasApplied;
  final AllotmentStatusEnum status;
  final int? allottedQuantity;
  final String? source;
  final DateTime? lastCheckedAt;
  final String? errorCode;
  final String? diagnosticMessage;

  PanIpoCheckModel({
    required this.panId,
    this.label,
    required this.panMasked,
    required this.hasApplied,
    required this.status,
    this.allottedQuantity,
    this.source,
    this.lastCheckedAt,
    this.errorCode,
    this.diagnosticMessage,
  });

  String get shortLabel =>
      (label != null && label!.trim().isNotEmpty) ? label!.trim() : panMasked;

  String get displayName => (label != null && label!.trim().isNotEmpty)
      ? '${label!.trim()} ($panMasked)'
      : panMasked;

  factory PanIpoCheckModel.fromJson(Map<String, dynamic> json) {
    final status = parseAllotmentStatus(json['status'] as String?);
    final isAllotted = status == AllotmentStatusEnum.allotted;
    final hasApplied = isAllotted || (json['hasApplied'] as bool? ?? false);
    final checkedRaw = json['lastCheckedAt'] ?? json['checkedAt'];
    return PanIpoCheckModel(
      panId: json['panId'] as String,
      label: json['label'] as String?,
      panMasked: json['panMasked'] as String? ?? '**********',
      hasApplied: hasApplied,
      status: status,
      allottedQuantity: (json['allottedQuantity'] as num?)?.toInt(),
      source: json['source'] as String?,
      lastCheckedAt:
          checkedRaw is String ? DateTime.tryParse(checkedRaw) : null,
      errorCode: json['errorCode'] as String?,
      diagnosticMessage: json['diagnosticMessage'] as String?,
    );
  }
}

class SubscriptionCategoryModel {
  final String key;
  final String label;
  final double times;
  final double? sharesOffered;
  final double? sharesBid;
  final int? applications;

  SubscriptionCategoryModel({
    required this.key,
    required this.label,
    required this.times,
    this.sharesOffered,
    this.sharesBid,
    this.applications,
  });

  factory SubscriptionCategoryModel.fromJson(Map<String, dynamic> json) {
    return SubscriptionCategoryModel(
      key: (json['key'] as String? ?? 'OTHER').toUpperCase(),
      label: json['label'] as String? ?? (json['key'] as String? ?? 'Other'),
      times: (json['times'] as num?)?.toDouble() ?? 0.0,
      sharesOffered: (json['sharesOffered'] as num?)?.toDouble(),
      sharesBid: (json['sharesBid'] as num?)?.toDouble(),
      applications: (json['applications'] as num?)?.toInt(),
    );
  }
}

class IpoSubscriptionModel {
  final String source; // 'NSE' | 'IPOGURU' | 'IPOS_MARKETS' | 'GROWW'
  final double? totalTimes;
  final List<SubscriptionCategoryModel> categories;
  final DateTime? updatedAt;
  final DateTime? checkedAt;
  final bool isFinal;

  IpoSubscriptionModel({
    required this.source,
    this.totalTimes,
    required this.categories,
    this.updatedAt,
    this.checkedAt,
    this.isFinal = false,
  });

  double? get effectiveTotalTimes {
    if (totalTimes != null) return totalTimes;
    for (final c in categories) {
      if (c.key == 'TOTAL') return c.times;
    }
    return null;
  }

  static IpoSubscriptionModel? tryFromJson(dynamic raw) {
    if (raw is! Map<String, dynamic>) return null;
    final rawCats = raw['categories'];
    if (rawCats is! List || rawCats.isEmpty) return null;
    final categories = rawCats
        .whereType<Map<String, dynamic>>()
        .map(SubscriptionCategoryModel.fromJson)
        .toList();
    if (categories.isEmpty) return null;
    return IpoSubscriptionModel(
      source: (raw['source'] as String? ?? 'NSE').toUpperCase(),
      totalTimes: (raw['totalTimes'] as num?)?.toDouble(),
      categories: categories,
      updatedAt: raw['updatedAt'] is String
          ? DateTime.tryParse(raw['updatedAt'] as String)
          : null,
      checkedAt: raw['checkedAt'] is String
          ? DateTime.tryParse(raw['checkedAt'] as String)
          : null,
      isFinal: raw['final'] as bool? ?? false,
    );
  }
}

class YearlyFinancialModel {
  final String year;
  final double? revenue;
  final double? profit;
  final double? totalAssets;

  const YearlyFinancialModel({
    required this.year,
    this.revenue,
    this.profit,
    this.totalAssets,
  });

  factory YearlyFinancialModel.fromJson(Map<String, dynamic> json) {
    return YearlyFinancialModel(
      year: (json['year'] as String? ?? '').trim(),
      revenue: (json['revenue'] as num?)?.toDouble(),
      profit: (json['profit'] as num?)?.toDouble(),
      totalAssets: (json['totalAssets'] as num?)?.toDouble(),
    );
  }
}

class IpoFinancialsModel {
  final String source;
  final String unit;
  final List<YearlyFinancialModel> years;
  final DateTime? checkedAt;

  const IpoFinancialsModel({
    required this.source,
    required this.unit,
    required this.years,
    this.checkedAt,
  });

  bool get hasRevenue => years.any((y) => y.revenue != null);
  bool get hasProfit => years.any((y) => y.profit != null);
  bool get hasTotalAssets => years.any((y) => y.totalAssets != null);
  bool get hasNegativeProfit => years.any((y) => (y.profit ?? 0) < 0);

  static IpoFinancialsModel? tryFromJson(dynamic raw) {
    if (raw is! Map<String, dynamic>) return null;
    final rawYears = raw['years'];
    if (rawYears is! List || rawYears.isEmpty) return null;
    final years = rawYears
        .whereType<Map<String, dynamic>>()
        .map(YearlyFinancialModel.fromJson)
        .where(
          (y) =>
              y.year.isNotEmpty &&
              (y.revenue != null || y.profit != null || y.totalAssets != null),
        )
        .toList();
    if (years.isEmpty) return null;
    years.sort((a, b) => (int.tryParse(a.year) ?? 0).compareTo(int.tryParse(b.year) ?? 0));
    return IpoFinancialsModel(
      source: (raw['source'] as String? ?? 'GROWW').toUpperCase(),
      unit: (raw['unit'] as String? ?? 'CR').toUpperCase(),
      years: years,
      checkedAt: raw['checkedAt'] is String
          ? DateTime.tryParse(raw['checkedAt'] as String)
          : null,
    );
  }
}

class IpoItemModel {
  final String id;
  final String? externalId;
  final String name;
  final String slug;
  final String issueType; // MAINBOARD or SME
  final DateTime? openDate;
  final DateTime? closeDate;
  final String? priceBand;
  final double? issuePrice;
  final double? listingPrice;
  final double? currentPrice;
  final int? lotSize;
  final double? issueSize;
  final double? gmpPrice;
  final double? gmpPercent;
  final double? gmpEstListingPrice;
  final DateTime? gmpUpdatedAt;
  final IpoSubscriptionModel? subscription;
  final IpoFinancialsModel? financials;
  final DateTime? allotmentDate;
  final DateTime? listingDate;
  final String registrar;
  final String officialVerificationUrl;
  final AllotmentStatusEnum status;
  final int? allottedQuantity;
  final DateTime? lastCheckedAt;
  final String? diagnosticMessage;
  final bool hasApplied;
  final int appliedPanCount;
  final int allottedPanCount;
  final List<PanIpoCheckModel> panChecks;
  final bool?
  isUpcomingExplicit; // Legacy cached flag; never used for classification.
  final DateTime? biddingOpensAt;
  final DateTime? biddingClosesAt;

  IpoItemModel({
    required this.id,
    this.externalId,
    required this.name,
    required this.slug,
    required this.issueType,
    this.openDate,
    this.closeDate,
    this.priceBand,
    this.issuePrice,
    this.listingPrice,
    this.currentPrice,
    this.lotSize,
    this.issueSize,
    this.gmpPrice,
    this.gmpPercent,
    this.gmpEstListingPrice,
    this.gmpUpdatedAt,
    this.subscription,
    this.financials,
    this.allotmentDate,
    this.listingDate,
    required this.registrar,
    required this.officialVerificationUrl,
    required this.status,
    this.allottedQuantity,
    this.lastCheckedAt,
    this.diagnosticMessage,
    this.hasApplied = false,
    this.appliedPanCount = 0,
    this.allottedPanCount = 0,
    this.panChecks = const [],
    this.isUpcomingExplicit,
    this.biddingOpensAt,
    this.biddingClosesAt,
  });

  PanIpoCheckModel? checkForPan(String panId) {
    for (final check in panChecks) {
      if (check.panId == panId) return check;
    }
    return null;
  }

  /// Project this IPO's allotment state for a specific PAN, or return the
  /// aggregated multi-PAN item when [panId] is null.
  IpoItemModel forPan(String? panId) {
    if (panId == null) return this;
    final check = checkForPan(panId);
    if (check == null) {
      return copyWith(
        status: AllotmentStatusEnum.notApplied,
        hasApplied: false,
        appliedPanCount: 0,
        allottedPanCount: 0,
        panChecks: const [],
        clearAllottedQuantity: true,
        clearLastCheckedAt: true,
        clearDiagnosticMessage: true,
      );
    }
    return copyWith(
      status: check.status,
      hasApplied: check.hasApplied,
      allottedQuantity: check.allottedQuantity,
      clearAllottedQuantity: check.allottedQuantity == null,
      lastCheckedAt: check.lastCheckedAt,
      clearLastCheckedAt: check.lastCheckedAt == null,
      diagnosticMessage: check.diagnosticMessage,
      clearDiagnosticMessage: check.diagnosticMessage == null,
      appliedPanCount: check.hasApplied ? 1 : 0,
      allottedPanCount: check.status == AllotmentStatusEnum.allotted ? 1 : 0,
      panChecks: [check],
    );
  }

  DateTime? get opensAt => biddingOpensAt ?? biddingTime(openDate, 10);
  DateTime? get closesAt =>
      biddingClosesAt ?? biddingTime(closeDate, issueType == 'SME' ? 16 : 17);

  IpoLifecycle lifecycleAt(DateTime now) {
    final opens = opensAt;
    final closes = closesAt;
    if (opens != null && closes != null && !closes.isAfter(opens)) {
      return IpoLifecycle.unknown;
    }
    if (closes != null && !now.isBefore(closes)) return IpoLifecycle.closed;
    if (listingPrice != null ||
        (listingDate != null && !now.isBefore(listingDate!))) {
      return IpoLifecycle.closed;
    }
    if (opens != null && now.isBefore(opens)) return IpoLifecycle.upcoming;
    if (opens != null &&
        closes != null &&
        !now.isBefore(opens) &&
        now.isBefore(closes)) {
      return IpoLifecycle.open;
    }
    return IpoLifecycle.unknown;
  }

  IpoLifecycle get lifecycle => lifecycleAt(DateTime.now());
  bool get isUpcoming => lifecycle == IpoLifecycle.upcoming;

  static double? _extractUpperPrice(String? priceBand) {
    if (priceBand == null || priceBand.isEmpty) return null;
    final clean = priceBand.replaceAll(',', '');
    final matches = RegExp(r'(\d+(?:\.\d+)?)').allMatches(clean);
    if (matches.isEmpty) return null;
    double maxVal = 0;
    for (final m in matches) {
      final val = double.tryParse(m.group(1) ?? '');
      if (val != null && val > maxVal) {
        maxVal = val;
      }
    }
    return maxVal > 0 ? maxVal : null;
  }

  /// Only use supplied prices; company-name guesses can invent a listing.
  double? get effectiveIssuePrice =>
      issuePrice ?? _extractUpperPrice(priceBand);
  double? get effectiveListingPrice => listingPrice;

  /// Profit/gain per share (Listing Price - Issue Price)
  double? get gainPerShare {
    final l = effectiveListingPrice;
    final i = effectiveIssuePrice;
    if (l == null || i == null) return null;
    return l - i;
  }

  /// Percentage profit or gain
  double? get gainPercentage {
    final g = gainPerShare;
    final i = effectiveIssuePrice;
    if (g == null || i == null || i <= 0) return null;
    return (g / i) * 100.0;
  }

  /// Total profit on this IPO based on allotted shares:
  /// (Listing Price - Issue Price) * allottedQuantity
  double? get totalProfit {
    final g = gainPerShare;
    final q = allottedQuantity;
    if (g == null || q == null || q <= 0) return null;
    return g * q;
  }

  /// Total investment for allotted shares: Issue Price * allottedQuantity
  double? get totalInvested {
    final i = effectiveIssuePrice;
    final q = allottedQuantity;
    if (i == null || q == null || q <= 0) return null;
    return i * q;
  }

  /// Total current market value on listing: Listing Price * allottedQuantity
  double? get totalCurrentValue {
    final l = effectiveListingPrice;
    final q = allottedQuantity;
    if (l == null || q == null || q <= 0) return null;
    return l * q;
  }

  factory IpoItemModel.fromJson(Map<String, dynamic> json) {
    final name = json['name'] as String;
    final slug = json['slug'] as String? ?? '';
    final priceBand = json['priceBand'] as String?;
    final lotSize = json['lotSize'] as int?;

    final status = parseAllotmentStatus(json['status'] as String?);
    final isAllotted = status == AllotmentStatusEnum.allotted;
    final hasApplied = isAllotted || (json['hasApplied'] as bool? ?? false);
    final rawChecks = json['panChecks'] as List? ?? [];
    final panChecks = rawChecks
        .map((c) => PanIpoCheckModel.fromJson(c as Map<String, dynamic>))
        .toList();

    return IpoItemModel(
      id: json['id'] as String,
      externalId: json['externalId'] as String?,
      name: name,
      slug: slug,
      issueType: json['issueType'] as String? ?? 'MAINBOARD',
      openDate: json['openDate'] != null
          ? parseScheduleDate(json['openDate'] as String?)
          : null,
      closeDate: json['closeDate'] != null
          ? parseScheduleDate(json['closeDate'] as String?)
          : null,
      priceBand: priceBand,
      issuePrice: json['issuePrice'] != null
          ? (json['issuePrice'] as num).toDouble()
          : _extractUpperPrice(priceBand),
      listingPrice: json['listingPrice'] != null
          ? (json['listingPrice'] as num).toDouble()
          : null,
      currentPrice: json['currentPrice'] != null
          ? (json['currentPrice'] as num).toDouble()
          : null,
      lotSize: lotSize,
      issueSize: json['issueSize'] != null
          ? (json['issueSize'] as num).toDouble()
          : null,
      gmpPrice: json['gmpPrice'] != null
          ? (json['gmpPrice'] as num).toDouble()
          : null,
      gmpPercent: json['gmpPercent'] != null
          ? (json['gmpPercent'] as num).toDouble()
          : null,
      gmpEstListingPrice: json['gmpEstListingPrice'] != null
          ? (json['gmpEstListingPrice'] as num).toDouble()
          : null,
      gmpUpdatedAt: json['gmpUpdatedAt'] != null
          ? DateTime.tryParse(json['gmpUpdatedAt'] as String)
          : null,
      subscription: IpoSubscriptionModel.tryFromJson(json['subscription']),
      financials: IpoFinancialsModel.tryFromJson(json['financials']),
      allotmentDate: json['allotmentDate'] != null
          ? parseScheduleDate(json['allotmentDate'] as String?)
          : null,
      listingDate: json['listingDate'] != null
          ? parseScheduleDate(json['listingDate'] as String?)
          : null,
      registrar: json['registrar'] as String? ?? 'UNKNOWN',
      officialVerificationUrl: json['officialVerificationUrl'] as String? ?? '',
      status: status,
      allottedQuantity: (json['allottedQuantity'] as num?)?.toInt(),
      lastCheckedAt: json['lastCheckedAt'] != null
          ? DateTime.tryParse(json['lastCheckedAt'])
          : null,
      diagnosticMessage: json['diagnosticMessage'] as String?,
      hasApplied: hasApplied,
      appliedPanCount:
          (json['appliedPanCount'] as num?)?.toInt() ?? (hasApplied ? 1 : 0),
      allottedPanCount:
          (json['allottedPanCount'] as num?)?.toInt() ?? (isAllotted ? 1 : 0),
      panChecks: panChecks,
      isUpcomingExplicit: json['isUpcoming'] as bool?,
      biddingOpensAt: DateTime.tryParse(
        json['biddingOpensAt'] as String? ?? '',
      ),
      biddingClosesAt: DateTime.tryParse(
        json['biddingClosesAt'] as String? ?? '',
      ),
    );
  }

  IpoItemModel copyWith({
    String? id,
    String? externalId,
    String? name,
    String? slug,
    String? issueType,
    DateTime? openDate,
    DateTime? closeDate,
    String? priceBand,
    double? issuePrice,
    double? listingPrice,
    double? currentPrice,
    int? lotSize,
    double? issueSize,
    double? gmpPrice,
    double? gmpPercent,
    double? gmpEstListingPrice,
    DateTime? gmpUpdatedAt,
    IpoSubscriptionModel? subscription,
    IpoFinancialsModel? financials,
    DateTime? allotmentDate,
    DateTime? listingDate,
    String? registrar,
    String? officialVerificationUrl,
    AllotmentStatusEnum? status,
    int? allottedQuantity,
    bool clearAllottedQuantity = false,
    DateTime? lastCheckedAt,
    bool clearLastCheckedAt = false,
    String? diagnosticMessage,
    bool clearDiagnosticMessage = false,
    bool? hasApplied,
    int? appliedPanCount,
    int? allottedPanCount,
    List<PanIpoCheckModel>? panChecks,
    bool? isUpcomingExplicit,
  }) {
    return IpoItemModel(
      id: id ?? this.id,
      externalId: externalId ?? this.externalId,
      name: name ?? this.name,
      slug: slug ?? this.slug,
      issueType: issueType ?? this.issueType,
      openDate: openDate ?? this.openDate,
      closeDate: closeDate ?? this.closeDate,
      priceBand: priceBand ?? this.priceBand,
      issuePrice: issuePrice ?? this.issuePrice,
      listingPrice: listingPrice ?? this.listingPrice,
      currentPrice: currentPrice ?? this.currentPrice,
      lotSize: lotSize ?? this.lotSize,
      issueSize: issueSize ?? this.issueSize,
      gmpPrice: gmpPrice ?? this.gmpPrice,
      gmpPercent: gmpPercent ?? this.gmpPercent,
      gmpEstListingPrice: gmpEstListingPrice ?? this.gmpEstListingPrice,
      gmpUpdatedAt: gmpUpdatedAt ?? this.gmpUpdatedAt,
      subscription: subscription ?? this.subscription,
      financials: financials ?? this.financials,
      allotmentDate: allotmentDate ?? this.allotmentDate,
      listingDate: listingDate ?? this.listingDate,
      registrar: registrar ?? this.registrar,
      officialVerificationUrl:
          officialVerificationUrl ?? this.officialVerificationUrl,
      status: status ?? this.status,
      allottedQuantity: clearAllottedQuantity
          ? null
          : allottedQuantity ?? this.allottedQuantity,
      lastCheckedAt:
          clearLastCheckedAt ? null : lastCheckedAt ?? this.lastCheckedAt,
      diagnosticMessage: clearDiagnosticMessage
          ? null
          : diagnosticMessage ?? this.diagnosticMessage,
      hasApplied: hasApplied ?? this.hasApplied,
      appliedPanCount: appliedPanCount ?? this.appliedPanCount,
      allottedPanCount: allottedPanCount ?? this.allottedPanCount,
      panChecks: panChecks ?? this.panChecks,
      isUpcomingExplicit: isUpcomingExplicit ?? this.isUpcomingExplicit,
      biddingOpensAt: openDate == null ? biddingOpensAt : null,
      biddingClosesAt: closeDate == null && issueType == null
          ? biddingClosesAt
          : null,
    );
  }
}

class AllotmentHistoryItemModel {
  final String id;
  final String? savedPanId;
  final String? panMasked;
  final String? panLabel;
  final AllotmentStatusEnum status;
  final int? allottedQuantity;
  final String source;
  final String? errorCode;
  final String? diagnosticMessage;
  final DateTime timestamp;

  AllotmentHistoryItemModel({
    required this.id,
    this.savedPanId,
    this.panMasked,
    this.panLabel,
    required this.status,
    this.allottedQuantity,
    required this.source,
    this.errorCode,
    this.diagnosticMessage,
    required this.timestamp,
  });

  String? get panDisplayName {
    final label = panLabel?.trim();
    if (label != null && label.isNotEmpty && panMasked != null) {
      return '$label ($panMasked)';
    }
    return label?.isNotEmpty == true ? label : panMasked;
  }

  factory AllotmentHistoryItemModel.fromJson(Map<String, dynamic> json) {
    return AllotmentHistoryItemModel(
      id: json['id'] as String,
      savedPanId: json['savedPanId'] as String?,
      panMasked: json['panMasked'] as String?,
      panLabel: json['panLabel'] as String?,
      status: parseAllotmentStatus(json['status'] as String?),
      allottedQuantity: (json['allottedQuantity'] as num?)?.toInt(),
      source: json['source'] as String? ?? 'PEEK',
      errorCode: json['errorCode'] as String?,
      diagnosticMessage: json['diagnosticMessage'] as String?,
      timestamp:
          DateTime.tryParse(json['timestamp'] as String? ?? '') ??
          DateTime.now(),
    );
  }
}
