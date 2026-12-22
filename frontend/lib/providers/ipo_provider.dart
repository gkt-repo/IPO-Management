import 'dart:convert';
import 'account_session_provider.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../core/api/api_client.dart';
import '../core/constants/api_constants.dart';
import '../core/models/ipo_model.dart';
import '../core/models/dashboard_summary_model.dart';

enum DashboardTab { open, closed, upcoming, applied }

extension DashboardTabLabel on DashboardTab {
  String get label => switch (this) {
    DashboardTab.open => 'Open',
    DashboardTab.closed => 'Closed',
    DashboardTab.upcoming => 'Upcoming',
    DashboardTab.applied => 'Applied',
  };
}

class IpoListState {
  final bool isLoading;
  final List<IpoItemModel> ipos;
  final DashboardSummaryModel? summary;
  final String? errorMessage;
  final String selectedIssueType; // 'ALL', 'MAINBOARD', or 'SME'
  final String? previousIssueTypeBeforeStatusFilter;
  final String
  selectedStatusFilter; // 'ALL', 'ALLOTTED', 'NOT_ALLOTTED', 'PENDING'
  final String searchQuery;
  final IpoLifecycle selectedLifecycle;
  final bool showAppliedOnly;
  final String? selectedPanId; // null = All PANs

  IpoListState({
    required this.isLoading,
    required this.ipos,
    this.summary,
    this.errorMessage,
    this.selectedIssueType = 'MAINBOARD',
    this.previousIssueTypeBeforeStatusFilter,
    this.selectedStatusFilter = 'ALL',
    this.searchQuery = '',
    this.selectedLifecycle = IpoLifecycle.open,
    this.showAppliedOnly = false,
    this.selectedPanId,
  });

  DashboardTab get selectedTab => showAppliedOnly
      ? DashboardTab.applied
      : switch (selectedLifecycle) {
          IpoLifecycle.closed => DashboardTab.closed,
          IpoLifecycle.upcoming => DashboardTab.upcoming,
          _ => DashboardTab.open,
        };

  factory IpoListState.initial() =>
      IpoListState(isLoading: false, ipos: [], selectedIssueType: 'MAINBOARD');

  IpoItemModel project(IpoItemModel ipo) => ipo.forPan(selectedPanId);

  List<IpoItemModel> get filteredIpos =>
      showAppliedOnly ? filteredIposForApplied() : filteredIposAt(DateTime.now());

  bool _matchesIssueType(IpoItemModel ipo) =>
      selectedIssueType == 'ALL' || ipo.issueType == selectedIssueType;

  bool _matchesSearchQuery(IpoItemModel ipo) {
    final q = searchQuery.trim().toLowerCase();
    return q.isEmpty ||
        ipo.name.toLowerCase().contains(q) ||
        ipo.registrar.toLowerCase().contains(q);
  }

  List<IpoItemModel> filteredIposFor(IpoLifecycle lifecycle, {DateTime? now}) =>
      filteredIposAt(now ?? DateTime.now(), lifecycle: lifecycle);

  List<IpoItemModel> filteredIposForApplied() {
    final result = ipos
        .map(project)
        .where((ipo) {
          if (!_matchesIssueType(ipo)) return false;
          if (!ipo.hasApplied) return false;
          return _matchesSearchAndStatus(ipo);
        })
        .toList();
    result.sort((a, b) {
      final dateA = a.closesAt ?? a.listingDate ?? a.opensAt;
      final dateB = b.closesAt ?? b.listingDate ?? b.opensAt;
      if (dateA == null && dateB != null) return 1;
      if (dateA != null && dateB == null) return -1;
      final cmp = dateA == null || dateB == null ? 0 : dateB.compareTo(dateA);
      return cmp != 0 ? cmp : a.name.compareTo(b.name);
    });
    return result;
  }

  List<IpoItemModel> filteredIposForTab(DashboardTab tab, {DateTime? now}) =>
      tab == DashboardTab.applied
          ? filteredIposForApplied()
          : filteredIposFor(
              switch (tab) {
                DashboardTab.closed => IpoLifecycle.closed,
                DashboardTab.upcoming => IpoLifecycle.upcoming,
                _ => IpoLifecycle.open,
              },
              now: now,
            );

  List<IpoItemModel> filteredIposAt(DateTime now, {IpoLifecycle? lifecycle}) {
    final activeLifecycle = lifecycle ?? selectedLifecycle;
    final result = ipos
        .map(project)
        .where((ipo) {
          if (!_matchesIssueType(ipo)) return false;
          if (ipo.lifecycleAt(now) != activeLifecycle) return false;
          return _matchesSearchAndStatus(ipo);
        })
        .toList();
    result.sort((a, b) {
      final dateA = activeLifecycle == IpoLifecycle.upcoming
          ? a.opensAt
          : a.closesAt ?? a.listingDate;
      final dateB = activeLifecycle == IpoLifecycle.upcoming
          ? b.opensAt
          : b.closesAt ?? b.listingDate;
      if (dateA == null && dateB != null) return 1;
      if (dateA != null && dateB == null) return -1;
      final cmp = dateA == null || dateB == null ? 0 : dateA.compareTo(dateB);
      return (activeLifecycle == IpoLifecycle.closed ? -cmp : cmp) != 0
          ? (activeLifecycle == IpoLifecycle.closed ? -cmp : cmp)
          : a.name.compareTo(b.name);
    });
    return result;
  }

  bool _isPendingStatus(AllotmentStatusEnum status) =>
      status != AllotmentStatusEnum.allotted &&
      status != AllotmentStatusEnum.notAllotted;

  bool _matchesStatusFilter(IpoItemModel ipo, String statusFilter) {
    if (statusFilter == 'ALL') return true;
    final targetStatus = parseAllotmentStatus(statusFilter);
    if (targetStatus == AllotmentStatusEnum.pending) {
      // Matches dashboard summary semantics: Pending excludes allotted and not-allotted checks.
      if (selectedPanId == null && ipo.panChecks.isNotEmpty) {
        return ipo.panChecks.any(
          (c) => c.hasApplied && _isPendingStatus(c.status),
        );
      }
      return ipo.hasApplied && _isPendingStatus(ipo.status);
    }
    if (targetStatus == AllotmentStatusEnum.notAllotted) {
      if (selectedPanId == null && ipo.panChecks.isNotEmpty) {
        return ipo.panChecks.any(
          (c) =>
              c.hasApplied && c.status == AllotmentStatusEnum.notAllotted,
        );
      }
      return ipo.hasApplied && ipo.status == AllotmentStatusEnum.notAllotted;
    }
    return ipo.status == targetStatus;
  }

  bool _matchesSearchAndStatus(IpoItemModel ipo) {
    if (!_matchesStatusFilter(ipo, selectedStatusFilter)) {
      return false;
    }
    return _matchesSearchQuery(ipo);
  }

  /// Counts matching per-PAN checks across [matchingIpos] so the filter bar
  /// stays aligned with summary card counts in multi-PAN All PANs mode.
  int statusCheckCount(String statusFilter, List<IpoItemModel> matchingIpos) {
    if (statusFilter == 'ALL') return matchingIpos.length;
    final targetStatus = parseAllotmentStatus(statusFilter);
    int total = 0;
    for (final ipo in matchingIpos) {
      if (selectedPanId == null && ipo.panChecks.isNotEmpty) {
        total += switch (targetStatus) {
          AllotmentStatusEnum.pending =>
            ipo.panChecks
                .where((c) => c.hasApplied && _isPendingStatus(c.status))
                .length,
          AllotmentStatusEnum.notAllotted =>
            ipo.panChecks
                .where(
                  (c) =>
                      c.hasApplied &&
                      c.status == AllotmentStatusEnum.notAllotted,
                )
                .length,
          AllotmentStatusEnum.allotted =>
            ipo.panChecks
                .where((c) => c.status == AllotmentStatusEnum.allotted)
                .length,
          _ => 1,
        };
      } else {
        total += 1;
      }
    }
    return total;
  }

  int lifecycleCount(IpoLifecycle lifecycle, {DateTime? now}) {
    final current = now ?? DateTime.now();
    return ipos
        .map(project)
        .where(
          (ipo) =>
              _matchesIssueType(ipo) &&
              ipo.lifecycleAt(current) == lifecycle &&
              _matchesSearchAndStatus(ipo),
        )
        .length;
  }

  int get appliedCount => ipos
      .map(project)
      .where(
        (ipo) =>
            _matchesIssueType(ipo) &&
            ipo.hasApplied &&
            _matchesSearchAndStatus(ipo),
      )
      .length;

  int tabCount(DashboardTab tab, {DateTime? now}) => switch (tab) {
    DashboardTab.open => lifecycleCount(IpoLifecycle.open, now: now),
    DashboardTab.closed => lifecycleCount(IpoLifecycle.closed, now: now),
    DashboardTab.upcoming => lifecycleCount(IpoLifecycle.upcoming, now: now),
    DashboardTab.applied => appliedCount,
  };

  List<IpoItemModel> unscheduledIposAt(DateTime now) =>
      ipos
          .map(project)
          .where(
            (ipo) =>
                _matchesIssueType(ipo) &&
                ipo.lifecycleAt(now) == IpoLifecycle.unknown &&
                _matchesSearchAndStatus(ipo),
          )
          .toList()
        ..sort((a, b) => a.name.compareTo(b.name));

  List<IpoItemModel> get unscheduledIpos => unscheduledIposAt(DateTime.now());

  /// List of allotted IPOs matching the active board, PAN, and search filters, latest first
  List<IpoItemModel> get allottedIpos {
    final list = ipos
        .map(project)
        .where(
          (ipo) =>
              _matchesIssueType(ipo) &&
              _matchesSearchQuery(ipo) &&
              ipo.status == AllotmentStatusEnum.allotted,
        )
        .toList();
    list.sort((a, b) {
      final dateA =
          a.listingDate ??
          a.allotmentDate ??
          a.closeDate ??
          a.openDate ??
          DateTime.fromMillisecondsSinceEpoch(0);
      final dateB =
          b.listingDate ??
          b.allotmentDate ??
          b.closeDate ??
          b.openDate ??
          DateTime.fromMillisecondsSinceEpoch(0);
      return dateB.compareTo(dateA);
    });
    return list;
  }

  /// Allotted IPOs that have complete listing P&L data (issue price, listing price, quantity)
  List<IpoItemModel> get listedAllottedIpos =>
      allottedIpos.where((ipo) => ipo.totalProfit != null).toList();

  /// Allotted IPOs that have not listed yet
  List<IpoItemModel> get awaitingListingIpos =>
      allottedIpos.where((ipo) => ipo.effectiveListingPrice == null).toList();

  /// Total allotted applications across allotted IPOs (counts multiple PANs separately)
  int get totalAllottedApplications {
    int total = 0;
    for (final ipo in allottedIpos) {
      total += ipo.allottedPanCount > 0 ? ipo.allottedPanCount : 1;
    }
    return total;
  }

  /// Total profit across listed allotted IPOs based on shares allotted
  double get totalAllottedProfit {
    double total = 0;
    for (final ipo in listedAllottedIpos) {
      total += ipo.totalProfit!;
    }
    return total;
  }

  /// Total investment across listed allotted IPOs (matches Listed Value & P&L cohort)
  double get totalAllottedInvested {
    double total = 0;
    for (final ipo in listedAllottedIpos) {
      total += ipo.totalInvested!;
    }
    return total;
  }

  /// Total investment locked in allotted IPOs awaiting listing
  double get awaitingListingInvested {
    double total = 0;
    for (final ipo in awaitingListingIpos) {
      if (ipo.totalInvested != null) {
        total += ipo.totalInvested!;
      }
    }
    return total;
  }

  /// Total shares allotted across listed allotted IPOs with P&L data
  int get listedAllottedShares {
    int total = 0;
    for (final ipo in listedAllottedIpos) {
      if (ipo.allottedQuantity != null) {
        total += ipo.allottedQuantity!;
      }
    }
    return total;
  }

  /// Total shares allotted across IPOs awaiting listing
  int get awaitingListingShares {
    int total = 0;
    for (final ipo in awaitingListingIpos) {
      if (ipo.allottedQuantity != null) {
        total += ipo.allottedQuantity!;
      }
    }
    return total;
  }

  /// Total listing value across listed allotted IPOs
  double get totalAllottedValue {
    double total = 0;
    for (final ipo in listedAllottedIpos) {
      total += ipo.totalCurrentValue!;
    }
    return total;
  }

  /// Total shares allotted across all allotted IPOs
  int get totalAllottedShares {
    int total = 0;
    for (final ipo in allottedIpos) {
      if (ipo.allottedQuantity != null) {
        total += ipo.allottedQuantity!;
      }
    }
    return total;
  }

  /// Overall listing return percentage across listed allotted IPOs
  double? get totalAllottedReturnPercentage {
    final invested = totalAllottedInvested;
    if (invested <= 0) return null;
    return (totalAllottedProfit / invested) * 100.0;
  }

  IpoListState copyWith({
    bool? isLoading,
    List<IpoItemModel>? ipos,
    DashboardSummaryModel? summary,
    String? errorMessage,
    String? selectedIssueType,
    String? previousIssueTypeBeforeStatusFilter,
    bool clearPreviousIssueType = false,
    String? selectedStatusFilter,
    String? searchQuery,
    IpoLifecycle? selectedLifecycle,
    bool? showAppliedOnly,
    String? selectedPanId,
    bool clearSelectedPanId = false,
  }) {
    return IpoListState(
      isLoading: isLoading ?? this.isLoading,
      ipos: ipos ?? this.ipos,
      summary: summary ?? this.summary,
      errorMessage: errorMessage,
      selectedIssueType: selectedIssueType ?? this.selectedIssueType,
      previousIssueTypeBeforeStatusFilter: clearPreviousIssueType
          ? null
          : previousIssueTypeBeforeStatusFilter ??
                this.previousIssueTypeBeforeStatusFilter,
      selectedStatusFilter: selectedStatusFilter ?? this.selectedStatusFilter,
      searchQuery: searchQuery ?? this.searchQuery,
      selectedLifecycle: selectedLifecycle ?? this.selectedLifecycle,
      showAppliedOnly: showAppliedOnly ?? this.showAppliedOnly,
      selectedPanId: clearSelectedPanId
          ? null
          : selectedPanId ?? this.selectedPanId,
    );
  }
}

class IpoListNotifier extends Notifier<IpoListState> {
  final ApiClient _apiClient = ApiClient();
  final FlutterSecureStorage _storage = const FlutterSecureStorage();

  @override
  IpoListState build() {
    ref.watch(accountSessionProvider);
    return IpoListState.initial();
  }

  bool _isCurrent(AccountSession session) =>
      ref.mounted && identical(ref.read(accountSessionProvider), session);

  Future<void> fetchIposAndSummary({bool silent = false}) async {
    final session = ref.read(accountSessionProvider);
    final userId = session.userId;
    if (userId == null) return;
    // Fast local database cache: load instantly if in-memory list is empty
    if (state.ipos.isEmpty) {
      try {
        final cachedIposRaw = await _storage.read(
          key: 'cached_ipos_list:$userId',
        );
        final cachedSummaryRaw = await _storage.read(
          key: 'cached_dashboard_summary:$userId',
        );
        if (!_isCurrent(session)) return;
        if (cachedIposRaw != null && cachedIposRaw.isNotEmpty) {
          final ipoJson = jsonDecode(cachedIposRaw) as List;
          final cachedList = ipoJson
              .map((i) => IpoItemModel.fromJson(i))
              .toList();
          DashboardSummaryModel? cachedSummary;
          if (cachedSummaryRaw != null && cachedSummaryRaw.isNotEmpty) {
            cachedSummary = DashboardSummaryModel.fromJson(
              jsonDecode(cachedSummaryRaw),
            );
          }
          state = state.copyWith(
            isLoading: false,
            ipos: cachedList,
            summary: cachedSummary,
          );
        }
      } catch (_) {
        // Fallback silently to network fetch
      }
    }

    if (!_isCurrent(session)) return;
    if (!silent && state.ipos.isEmpty) {
      state = state.copyWith(isLoading: true, errorMessage: null);
    }

    try {
      // Schedule freshness must not depend on a successful portfolio request.
      final ipoRes = await _apiClient.dio.get(ApiConstants.ipoList);
      if (!_isCurrent(session)) return;
      final list = (ipoRes.data as List)
          .map((i) => IpoItemModel.fromJson(i))
          .toList();
      state = state.copyWith(isLoading: false, ipos: list);
      await _storage
          .write(
            key: 'cached_ipos_list:$userId',
            value: jsonEncode(ipoRes.data),
          )
          .catchError((_) {});
      try {
        if (!_isCurrent(session)) return;
        final summaryRes = await _apiClient.dio.get(ApiConstants.dashboard);
        if (!_isCurrent(session)) return;
        final parsedSummary = DashboardSummaryModel.fromJson(summaryRes.data);
        final selectedStillValid = state.selectedPanId == null ||
            parsedSummary.pans.any((p) => p.id == state.selectedPanId);
        state = state.copyWith(
          summary: parsedSummary,
          clearSelectedPanId: !selectedStillValid,
        );
        await _storage
            .write(
              key: 'cached_dashboard_summary:$userId',
              value: jsonEncode(summaryRes.data),
            )
            .catchError((_) {});
      } catch (_) {
        // The current catalogue remains usable if portfolio totals are unavailable.
      }
    } catch (e) {
      if (!_isCurrent(session)) return;
      state = state.copyWith(
        isLoading: false,
        errorMessage: state.ipos.isEmpty
            ? 'Failed to load IPO data'
            : 'Could not refresh schedules. Showing saved data; dates may be outdated.',
      );
    }
  }

  Future<bool> toggleApplied(String ipoId, {String? panId}) async {
    final session = ref.read(accountSessionProvider);
    final userId = session.userId;
    if (userId == null) return false;
    final targetPanId = panId ?? state.selectedPanId;

    try {
      final res = await _apiClient.dio.post(
        '${ApiConstants.ipoList}/$ipoId/toggle-applied',
        data: {
          'panId': ?targetPanId,
        },
      );
      if (!_isCurrent(session)) return false;
      final payload = res.data as Map<String, dynamic>;
      _applyServerToggleResponse(ipoId, payload);
      await _patchCachedIpo(userId, session, ipoId, payload);
      await _refreshSummary(userId, session);
      return true;
    } catch (_) {
      if (!_isCurrent(session)) return false;
      fetchIposAndSummary(silent: true);
      return false;
    }
  }

  Future<bool> setAppliedPans(String ipoId, List<String> selectedPanIds) async {
    final session = ref.read(accountSessionProvider);
    final userId = session.userId;
    if (userId == null) return false;
    try {
      final res = await _apiClient.dio.put(
        '${ApiConstants.ipoList}/$ipoId/applied-pans',
        data: {'selectedPanIds': selectedPanIds},
      );
      if (!_isCurrent(session)) return false;
      final payload = res.data as Map<String, dynamic>;
      _applyServerToggleResponse(ipoId, payload);
      await _patchCachedIpo(userId, session, ipoId, payload);
      await _refreshSummary(userId, session);
      return true;
    } catch (_) {
      if (!_isCurrent(session)) return false;
      await fetchIposAndSummary(silent: true);
      return false;
    }
  }

  Future<void> _refreshSummary(String userId, AccountSession session) async {
    try {
      final summaryRes = await _apiClient.dio.get(ApiConstants.dashboard);
      if (!_isCurrent(session)) return;
      state = state.copyWith(
        summary: DashboardSummaryModel.fromJson(summaryRes.data),
      );
      await _storage
          .write(
            key: 'cached_dashboard_summary:$userId',
            value: jsonEncode(summaryRes.data),
          )
          .catchError((_) {});
    } catch (_) {
      // Toggle already succeeded; keep current UI state if summary refresh fails.
    }
  }

  Future<void> _patchCachedIpo(
    String userId,
    AccountSession session,
    String ipoId,
    Map<String, dynamic> data,
  ) async {
    try {
      final raw = await _storage.read(key: 'cached_ipos_list:$userId');
      if (!_isCurrent(session) || raw == null || raw.isEmpty) return;
      final list = (jsonDecode(raw) as List).cast<dynamic>();
      final aggApplied = data['aggregatedHasApplied'] ?? data['hasApplied'];
      final aggStatus = data['aggregatedStatus'] ?? data['status'];
      bool changed = false;
      for (final entry in list) {
        if (entry is Map<String, dynamic> && entry['id'] == ipoId) {
          if (aggApplied != null) entry['hasApplied'] = aggApplied;
          if (aggStatus != null) entry['status'] = aggStatus;
          if (data['appliedPanCount'] != null) {
            entry['appliedPanCount'] = data['appliedPanCount'];
          }
          if (data['allottedPanCount'] != null) {
            entry['allottedPanCount'] = data['allottedPanCount'];
          }
          if (data['panChecks'] is List) {
            entry['panChecks'] = data['panChecks'];
            final allottedSum = (data['panChecks'] as List)
                .whereType<Map<String, dynamic>>()
                .where((c) => (c['status'] as String?)?.toUpperCase() == 'ALLOTTED')
                .fold<int?>(null, (acc, c) {
              final qty = (c['allottedQuantity'] as num?)?.toInt();
              if (qty == null) return acc;
              return (acc ?? 0) + qty;
            });
            entry['allottedQuantity'] = allottedSum;
          }
          if (aggApplied == false) {
            entry['lastCheckedAt'] = null;
            entry['diagnosticMessage'] = null;
          }
          changed = true;
          break;
        }
      }
      if (changed && _isCurrent(session)) {
        await _storage
            .write(key: 'cached_ipos_list:$userId', value: jsonEncode(list))
            .catchError((_) {});
      }
    } catch (_) {
      // Cache patch is best-effort.
    }
  }

  void _applyServerToggleResponse(String ipoId, Map<String, dynamic> data) {
    final rawPanChecks = data['panChecks'] as List?;
    final parsedPanChecks = rawPanChecks
        ?.map((c) => PanIpoCheckModel.fromJson(c as Map<String, dynamic>))
        .toList();
    final aggStatusStr =
        (data['aggregatedStatus'] ?? data['status']) as String?;
    final aggApplied =
        (data['aggregatedHasApplied'] ?? data['hasApplied']) as bool?;

    final updated = state.ipos.map((ipo) {
      if (ipo.id != ipoId) return ipo;
      final nextChecks = parsedPanChecks ?? ipo.panChecks;
      final allottedSum = nextChecks
          .where((c) => c.status == AllotmentStatusEnum.allotted)
          .fold<int?>(null, (acc, c) {
        if (c.allottedQuantity == null) return acc;
        return (acc ?? 0) + c.allottedQuantity!;
      });

      return ipo.copyWith(
        hasApplied: aggApplied ?? ipo.hasApplied,
        status: aggStatusStr != null
            ? parseAllotmentStatus(aggStatusStr)
            : ipo.status,
        appliedPanCount:
            (data['appliedPanCount'] as num?)?.toInt() ?? nextChecks.length,
        allottedPanCount: (data['allottedPanCount'] as num?)?.toInt() ??
            nextChecks
                .where((c) => c.status == AllotmentStatusEnum.allotted)
                .length,
        panChecks: nextChecks,
        allottedQuantity: allottedSum,
        clearAllottedQuantity: allottedSum == null,
        clearLastCheckedAt: aggApplied == false,
        clearDiagnosticMessage: aggApplied == false,
      );
    }).toList();

    state = state.copyWith(ipos: updated);
  }

  void setPanFilter(String? panId) {
    state = panId == null
        ? state.copyWith(clearSelectedPanId: true)
        : state.copyWith(selectedPanId: panId);
  }

  void setIssueTypeFilter(String issueType) {
    if (issueType != 'ALL' && issueType != 'MAINBOARD' && issueType != 'SME') {
      return;
    }
    state = state.copyWith(
      selectedIssueType: issueType,
      clearPreviousIssueType: true,
    );
  }

  void setLifecycleFilter(IpoLifecycle lifecycle) {
    final restoredBoard = state.previousIssueTypeBeforeStatusFilter;
    state = state.copyWith(
      selectedLifecycle: lifecycle,
      showAppliedOnly: false,
      selectedStatusFilter: 'ALL',
      selectedIssueType: restoredBoard ?? state.selectedIssueType,
      clearPreviousIssueType: true,
    );
  }

  void setDashboardTab(DashboardTab tab) {
    if (tab == DashboardTab.applied) {
      final restoredBoard = state.previousIssueTypeBeforeStatusFilter;
      state = state.copyWith(
        showAppliedOnly: true,
        selectedStatusFilter: 'ALL',
        selectedIssueType: restoredBoard ?? state.selectedIssueType,
        clearPreviousIssueType: true,
      );
      return;
    }
    setLifecycleFilter(switch (tab) {
      DashboardTab.closed => IpoLifecycle.closed,
      DashboardTab.upcoming => IpoLifecycle.upcoming,
      _ => IpoLifecycle.open,
    });
  }

  void setStatusFilter(String status) {
    if (status == 'ALL') {
      final restoredBoard = state.previousIssueTypeBeforeStatusFilter;
      state = state.copyWith(
        selectedStatusFilter: status,
        selectedIssueType: restoredBoard ?? state.selectedIssueType,
        clearPreviousIssueType: true,
      );
      return;
    }
    state = state.copyWith(
      selectedStatusFilter: status,
      showAppliedOnly: true,
      selectedIssueType: 'ALL',
      previousIssueTypeBeforeStatusFilter: state.selectedIssueType != 'ALL'
          ? state.selectedIssueType
          : state.previousIssueTypeBeforeStatusFilter,
    );
  }

  void setSearchQuery(String query) {
    state = state.copyWith(searchQuery: query);
  }
}

final ipoListProvider = NotifierProvider<IpoListNotifier, IpoListState>(
  IpoListNotifier.new,
);
