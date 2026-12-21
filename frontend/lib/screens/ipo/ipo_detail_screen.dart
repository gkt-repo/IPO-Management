import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../core/api/api_client.dart';
import '../../core/constants/app_colors.dart';
import '../../core/models/ipo_model.dart';
import '../../providers/account_session_provider.dart';
import '../../providers/ipo_provider.dart';
import '../../providers/refresh_job_provider.dart';

class IpoDetailScreen extends ConsumerStatefulWidget {
  final String ipoId;

  const IpoDetailScreen({super.key, required this.ipoId});

  @override
  ConsumerState<IpoDetailScreen> createState() => _IpoDetailScreenState();
}

class _IpoDetailScreenState extends ConsumerState<IpoDetailScreen> {
  final ApiClient _apiClient = ApiClient();
  bool _isLoading = true;
  IpoItemModel? _ipo;
  List<PanIpoCheckModel> _panChecks = [];
  AllotmentStatusEnum _currentStatus = AllotmentStatusEnum.notApplied;
  int? _allottedQuantity;
  int _appliedPanCount = 0;
  int _allottedPanCount = 0;
  DateTime? _lastCheckedAt;
  String? _diagnosticMessage;
  List<AllotmentHistoryItemModel> _history = [];
  String? _errorMessage;
  final Set<String> _togglingPanIds = {};

  @override
  void initState() {
    super.initState();
    _loadDetails();
  }

  Future<void> _loadDetails({bool silent = false}) async {
    final session = ref.read(accountSessionProvider);
    if (!silent || _ipo == null) {
      setState(() {
        _isLoading = true;
        _errorMessage = null;
      });
    } else if (_errorMessage != null) {
      setState(() => _errorMessage = null);
    }
    try {
      final res = await _apiClient.dio.get('/api/ipo/${widget.ipoId}');
      final ipoData = res.data['ipo'] as Map<String, dynamic>;
      final rawPanChecks = res.data['panChecks'] as List? ?? [];
      final checkData = res.data['currentCheck'] as Map<String, dynamic>?;
      final historyData = res.data['history'] as List? ?? [];

      if (!mounted ||
          !identical(ref.read(accountSessionProvider), session)) {
        return;
      }
      final parsedPanChecks = rawPanChecks
          .map((c) => PanIpoCheckModel.fromJson(c as Map<String, dynamic>))
          .toList();

      setState(() {
        _ipo = IpoItemModel.fromJson(ipoData);
        _panChecks = parsedPanChecks;
        _currentStatus = AllotmentStatusEnum.notApplied;
        _allottedQuantity = null;
        _lastCheckedAt = null;
        _diagnosticMessage = null;
        _appliedPanCount = (res.data['appliedPanCount'] as num?)?.toInt() ??
            parsedPanChecks.where((c) => c.hasApplied).length;
        _allottedPanCount = (res.data['allottedPanCount'] as num?)?.toInt() ??
            parsedPanChecks
                .where((c) => c.status == AllotmentStatusEnum.allotted)
                .length;

        if (checkData != null) {
          _currentStatus = parseAllotmentStatus(checkData['status'] as String?);
          _allottedQuantity = (checkData['allottedQuantity'] as num?)?.toInt();
          _lastCheckedAt = checkData['checkedAt'] != null
              ? DateTime.tryParse(checkData['checkedAt'] as String)
              : null;
          _diagnosticMessage = checkData['diagnosticMessage'] as String?;
        }
        _history = historyData
            .map(
              (h) =>
                  AllotmentHistoryItemModel.fromJson(h as Map<String, dynamic>),
            )
            .toList();
        _isLoading = false;
      });
    } catch (e) {
      if (!mounted ||
          !identical(ref.read(accountSessionProvider), session)) {
        return;
      }
      setState(() {
        _isLoading = false;
        if (_ipo == null) {
          _errorMessage = 'Failed to load IPO details';
        }
      });
    }
  }

  Future<void> _openOfficialVerificationUrl() async {
    final urlStr = _ipo?.officialVerificationUrl;
    if (urlStr == null || urlStr.isEmpty) return;

    if (mounted) {
      context.push(
        '/webview',
        extra: {
          'url': urlStr,
          'title': '${_ipo?.registrar ?? "Registrar"} Allotment Portal',
        },
      );
    }
  }

  Widget _buildStatusBanner() {
    Color bg;
    Color fg;
    IconData icon;
    String title;
    String sub;

    switch (_currentStatus) {
      case AllotmentStatusEnum.allotted:
        bg = AppColors.success.withValues(alpha: 0.12);
        fg = AppColors.success;
        icon = Icons.check_circle_rounded;
        final panSuffix =
            _allottedPanCount > 1 ? ' across $_allottedPanCount PANs' : '';
        title = _allottedQuantity != null && _allottedQuantity! > 0
            ? '$_allottedQuantity Shares Allotted$panSuffix!'
            : 'Allotment Confirmed$panSuffix';
        sub = 'Automated check verified against registrar records.';
        break;
      case AllotmentStatusEnum.notAllotted:
        bg = AppColors.neutral.withValues(alpha: 0.12);
        fg = AppColors.neutral;
        icon = Icons.cancel_rounded;
        title = 'No Shares Allotted';
        sub =
            'A conclusive check confirmed zero shares allotted for the applied PAN${_appliedPanCount > 1 ? 's' : ''}.';
        break;
      case AllotmentStatusEnum.pending:
        bg = AppColors.warning.withValues(alpha: 0.12);
        fg = AppColors.warning;
        icon = Icons.hourglass_top_rounded;
        title = 'Allotment Pending';
        sub = _diagnosticMessage?.trim().isNotEmpty == true
            ? _diagnosticMessage!
            : 'Allotment result is not confirmed yet. Verify it on the registrar portal.';
        break;
      case AllotmentStatusEnum.lookupFailed:
        bg = AppColors.error.withValues(alpha: 0.12);
        fg = AppColors.error;
        icon = Icons.error_outline_rounded;
        title = 'Automated Lookup Inconclusive';
        sub = _diagnosticMessage ??
            'A technical failure or anti-automation barrier prevented lookup. Never assumed non-allotted.';
        break;
      case AllotmentStatusEnum.notSupported:
        bg = AppColors.info.withValues(alpha: 0.12);
        fg = AppColors.info;
        icon = Icons.info_outline_rounded;
        title = 'Registrar Not Supported';
        sub =
            'Automated check is not supported for this registrar. Please verify via official registrar page below.';
        break;
      case AllotmentStatusEnum.notApplied:
        bg = Colors.grey.shade100;
        fg = AppColors.textPrimary;
        icon = Icons.info_outline_rounded;
        title = 'Not Applied';
        sub =
            'No PAN is marked as applied for this IPO yet. Toggle any PAN below to track allotment.';
        break;
    }

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: fg.withValues(alpha: 0.3)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 32, color: fg),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.bold,
                    color: fg,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  sub,
                  style: TextStyle(
                    fontSize: 13,
                    color: Colors.grey.shade800,
                    height: 1.3,
                  ),
                ),
                if (_lastCheckedAt != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    'Checked: ${DateFormat('dd MMM yyyy, hh:mm a').format(_lastCheckedAt!.toLocal())}',
                    style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildPanApplicationsCard() {
    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(
          color: _appliedPanCount > 0 ? AppColors.primary : AppColors.border,
          width: _appliedPanCount > 0 ? 1.5 : 1,
        ),
      ),
      color: Colors.white,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Track by PAN ($_appliedPanCount/${_panChecks.length})',
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.bold,
                    color: AppColors.textPrimary,
                  ),
                ),
                TextButton.icon(
                  onPressed: () async {
                    await context.push('/pan-settings');
                    if (mounted) _loadDetails();
                  },
                  icon: const Icon(Icons.credit_card, size: 15),
                  label: const Text('Manage PANs'),
                ),
              ],
            ),
            const Divider(height: 12),
            if (_panChecks.isEmpty) ...[
              const SizedBox(height: 6),
              const Text(
                'No PAN cards added yet. Add one or more PANs to mark this IPO as applied.',
                style: TextStyle(fontSize: 13, color: AppColors.textSecondary),
              ),
              const SizedBox(height: 12),
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                ),
                onPressed: () async {
                  await context.push('/pan-settings');
                  if (mounted) _loadDetails();
                },
                icon: const Icon(Icons.add_card, size: 18),
                label: const Text('Add PAN Card'),
              ),
            ] else
              ..._panChecks.map((check) {
                final isAllotted = check.status == AllotmentStatusEnum.allotted;
                final statusColor = switch (check.status) {
                  AllotmentStatusEnum.allotted => AppColors.success,
                  AllotmentStatusEnum.notAllotted => AppColors.neutral,
                  AllotmentStatusEnum.lookupFailed => AppColors.error,
                  AllotmentStatusEnum.notSupported => AppColors.info,
                  AllotmentStatusEnum.notApplied => AppColors.textSecondary,
                  _ => AppColors.warning,
                };
                final statusText = isAllotted &&
                        check.allottedQuantity != null &&
                        check.allottedQuantity! > 0
                    ? '${check.allottedQuantity} Shares Allotted'
                    : allotmentStatusLabel(check.status);

                return Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 10,
                    ),
                    decoration: BoxDecoration(
                      color: check.hasApplied
                          ? AppColors.primary.withValues(alpha: 0.03)
                          : AppColors.background,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(
                        color: isAllotted
                            ? AppColors.success.withValues(alpha: 0.4)
                            : AppColors.border,
                      ),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                check.displayName,
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 14,
                                  color: AppColors.textPrimary,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Wrap(
                                spacing: 8,
                                runSpacing: 4,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 7,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: statusColor.withValues(
                                        alpha: 0.12,
                                      ),
                                      borderRadius: BorderRadius.circular(5),
                                    ),
                                    child: Text(
                                      statusText.toUpperCase(),
                                      style: TextStyle(
                                        fontSize: 10,
                                        fontWeight: FontWeight.bold,
                                        color: statusColor,
                                      ),
                                    ),
                                  ),
                                  if (check.lastCheckedAt != null)
                                    Text(
                                      DateFormat(
                                        'dd MMM, hh:mm a',
                                      ).format(check.lastCheckedAt!.toLocal()),
                                      style: const TextStyle(
                                        fontSize: 11,
                                        color: AppColors.textSecondary,
                                      ),
                                    ),
                                ],
                              ),
                              if (check.diagnosticMessage != null &&
                                  (check.status ==
                                          AllotmentStatusEnum.lookupFailed ||
                                      check.status ==
                                          AllotmentStatusEnum.pending)) ...[
                                const SizedBox(height: 4),
                                Text(
                                  check.diagnosticMessage!,
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: check.status ==
                                            AllotmentStatusEnum.lookupFailed
                                        ? AppColors.error
                                        : AppColors.textSecondary,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                        Switch(
                          value: check.hasApplied,
                          activeThumbColor: AppColors.primary,
                          onChanged: (isAllotted ||
                                  _togglingPanIds.contains(check.panId))
                              ? null
                              : (_) async {
                                  setState(
                                    () => _togglingPanIds.add(check.panId),
                                  );
                                  final ok = await ref
                                      .read(ipoListProvider.notifier)
                                      .toggleApplied(
                                        widget.ipoId,
                                        panId: check.panId,
                                      );
                                  if (!mounted) return;
                                  setState(
                                    () => _togglingPanIds.remove(check.panId),
                                  );
                                  if (!ok) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text(
                                          'Could not update application status. Please try again.',
                                        ),
                                        backgroundColor: AppColors.error,
                                      ),
                                    );
                                  }
                                  await _loadDetails(silent: true);
                                },
                        ),
                      ],
                    ),
                  ),
                );
              }),
          ],
        ),
      ),
    );
  }

  Widget _buildDetailRow(String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8.0),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            label,
            style: const TextStyle(
              fontSize: 13,
              color: AppColors.textSecondary,
            ),
          ),
          const SizedBox(width: 12),
          Flexible(
            child: Text(
              value,
              textAlign: TextAlign.end,
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.bold,
                color: AppColors.textPrimary,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildAllotmentProfitDetailCard() {
    if (_ipo == null ||
        _currentStatus != AllotmentStatusEnum.allotted ||
        _allottedQuantity == null ||
        _allottedQuantity! <= 0) {
      return const SizedBox.shrink();
    }
    final currencyFormatter = NumberFormat.currency(
      locale: 'en_IN',
      symbol: '₹',
      decimalDigits: 0,
    );
    final shares = _allottedQuantity!;
    final issuePrice = _ipo!.effectiveIssuePrice;
    final listingPrice = _ipo!.effectiveListingPrice;
    final gainPerShare = _ipo!.gainPerShare;
    final gainPct = _ipo!.gainPercentage;
    final profit = gainPerShare != null ? gainPerShare * shares : null;
    final invested = issuePrice != null ? issuePrice * shares : null;
    final currentValue = listingPrice != null ? listingPrice * shares : null;
    final isProfit = (profit ?? 0) >= 0;
    final profitColor = isProfit ? AppColors.success : AppColors.error;
    final allottedPans = _panChecks
        .where((c) => c.status == AllotmentStatusEnum.allotted)
        .toList();

    return Card(
      elevation: 0,
      margin: const EdgeInsets.only(top: 20),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: profitColor.withValues(alpha: 0.3)),
      ),
      color: Colors.white,
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Row(
                  children: [
                    Icon(
                      isProfit ? Icons.trending_up : Icons.trending_down,
                      color: profitColor,
                      size: 22,
                    ),
                    const SizedBox(width: 8),
                    const Text(
                      'Allotment Profit Calculation',
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 15,
                        color: AppColors.textPrimary,
                      ),
                    ),
                  ],
                ),
                if (gainPct != null)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 4,
                    ),
                    decoration: BoxDecoration(
                      color: profitColor.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Text(
                      '${isProfit ? '+' : ''}${gainPct.toStringAsFixed(1)}%',
                      style: TextStyle(
                        color: profitColor,
                        fontWeight: FontWeight.bold,
                        fontSize: 12,
                      ),
                    ),
                  ),
              ],
            ),
            const Divider(height: 20),
            if (profit != null) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: profitColor.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: profitColor.withValues(alpha: 0.2)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'TOTAL PROFIT ON ALLOTTED SHARES',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.bold,
                        color: AppColors.textSecondary,
                        letterSpacing: 0.5,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${isProfit ? '+' : '-'}${currencyFormatter.format(profit.abs())}',
                      style: TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.bold,
                        color: profitColor,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '($shares Shares × ${currencyFormatter.format(gainPerShare?.abs() ?? 0)} ${isProfit ? 'Gain' : 'Loss'} per share)',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
            ],
            _buildDetailRow('Total Shares Allotted', '$shares Shares'),
            if (allottedPans.length > 1)
              ...allottedPans.map(
                (p) => _buildDetailRow(
                  '  • ${p.shortLabel}',
                  '${p.allottedQuantity ?? 0} Shares',
                ),
              ),
            _buildDetailRow(
              'Issued Price',
              issuePrice != null ? currencyFormatter.format(issuePrice) : 'N/A',
            ),
            _buildDetailRow(
              'Listed Price',
              listingPrice != null
                  ? currencyFormatter.format(listingPrice)
                  : 'Awaiting Listing',
            ),
            if (invested != null)
              _buildDetailRow(
                'Total Invested Amount',
                currencyFormatter.format(invested),
              ),
            if (currentValue != null)
              _buildDetailRow(
                'Listing Day Value',
                currencyFormatter.format(currentValue),
              ),
            if (_ipo!.currentPrice != null) ...[
              _buildDetailRow(
                'Current Market Price (CMP)',
                '₹${_ipo!.currentPrice!.toStringAsFixed(2)}',
              ),
              _buildDetailRow(
                'Current Holding Value',
                currencyFormatter.format(_ipo!.currentPrice! * shares),
              ),
            ],
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(refreshJobProvider, (previous, next) {
      if (previous?.isRefreshing == true && !next.isRefreshing && mounted) {
        _loadDetails(silent: true);
      }
    });

    final appliedPanNames = _panChecks
        .where((c) => c.hasApplied)
        .map((c) => c.displayName)
        .join(', ');

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, result) {
        if (didPop) return;
        if (context.canPop()) {
          context.pop();
        } else {
          context.go('/dashboard');
        }
      },
      child: Scaffold(
        backgroundColor: AppColors.background,
        appBar: AppBar(
          title: Text(_ipo?.name ?? 'IPO Details'),
          backgroundColor: AppColors.primary,
          foregroundColor: Colors.white,
          leading: IconButton(
            icon: const Icon(Icons.arrow_back),
            onPressed: () {
              if (context.canPop()) {
                context.pop();
              } else {
                context.go('/dashboard');
              }
            },
          ),
        ),
        body: _isLoading
            ? const Center(child: CircularProgressIndicator())
            : _errorMessage != null
                ? Center(child: Text(_errorMessage!))
                : SingleChildScrollView(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        _buildPanApplicationsCard(),
                        const SizedBox(height: 14),

                        _buildStatusBanner(),
                        if (_currentStatus == AllotmentStatusEnum.allotted &&
                            _allottedQuantity != null &&
                            _allottedQuantity! > 0)
                          _buildAllotmentProfitDetailCard(),
                        const SizedBox(height: 20),

                        // Official Registrar Verification Action Card
                        Card(
                          elevation: 0,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                            side: const BorderSide(color: AppColors.border),
                          ),
                          color: Colors.white,
                          child: Padding(
                            padding: const EdgeInsets.all(18),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                const Row(
                                  children: [
                                    Icon(
                                      Icons.verified_user_outlined,
                                      color: AppColors.accent,
                                      size: 24,
                                    ),
                                    SizedBox(width: 10),
                                    Expanded(
                                      child: Text(
                                        'Official Registrar Verification',
                                        style: TextStyle(
                                          fontWeight: FontWeight.bold,
                                          fontSize: 15,
                                          color: AppColors.textPrimary,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 8),
                                const Text(
                                  'PEEK is an automated aggregator, not the final authority. Open the official registrar allotment portal to verify independently with your PANs.',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: AppColors.textSecondary,
                                    height: 1.4,
                                  ),
                                ),
                                const SizedBox(height: 14),
                                ElevatedButton.icon(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: AppColors.accent,
                                    foregroundColor: Colors.white,
                                    padding: const EdgeInsets.symmetric(
                                      vertical: 14,
                                    ),
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(8),
                                    ),
                                  ),
                                  onPressed: _openOfficialVerificationUrl,
                                  icon: const Icon(Icons.open_in_new, size: 18),
                                  label: Text(
                                    'Verify on ${_ipo?.registrar ?? "Registrar"} Portal',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 14,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 20),

                        // Issue Metadata Card
                        Card(
                          elevation: 0,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                            side: const BorderSide(color: AppColors.border),
                          ),
                          color: Colors.white,
                          child: Padding(
                            padding: const EdgeInsets.all(18),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text(
                                  'Issue Details',
                                  style: TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.bold,
                                    color: AppColors.textPrimary,
                                  ),
                                ),
                                const Divider(height: 20),
                                _buildDetailRow(
                                  'Issue Type',
                                  _ipo?.issueType ?? 'MAINBOARD',
                                ),
                                if (_ipo?.priceBand != null)
                                  _buildDetailRow(
                                    'Price Band',
                                    _ipo!.priceBand!,
                                  ),
                                if (_ipo?.effectiveIssuePrice != null)
                                  _buildDetailRow(
                                    'Issued Price',
                                    '₹${_ipo!.effectiveIssuePrice!.toStringAsFixed(0)}',
                                  ),
                                if (_ipo?.effectiveListingPrice != null)
                                  _buildDetailRow(
                                    'Listed Price',
                                    '₹${_ipo!.effectiveListingPrice!.toStringAsFixed(0)}',
                                  ),
                                if (_ipo?.lotSize != null)
                                  _buildDetailRow(
                                    'Lot Size',
                                    '${_ipo!.lotSize} Shares',
                                  ),
                                if (_ipo?.openDate != null)
                                  _buildDetailRow(
                                    'Issue Open',
                                    DateFormat(
                                      'dd MMM yyyy',
                                    ).format(_ipo!.openDate!),
                                  ),
                                if (_ipo?.closeDate != null)
                                  _buildDetailRow(
                                    'Issue Close',
                                    DateFormat(
                                      'dd MMM yyyy',
                                    ).format(_ipo!.closeDate!),
                                  ),
                                if (_ipo?.allotmentDate != null)
                                  _buildDetailRow(
                                    'Basis of Allotment',
                                    DateFormat(
                                      'dd MMM yyyy',
                                    ).format(_ipo!.allotmentDate!),
                                  ),
                                if (_ipo?.listingDate != null)
                                  _buildDetailRow(
                                    'Listing Date',
                                    DateFormat(
                                      'dd MMM yyyy',
                                    ).format(_ipo!.listingDate!),
                                  ),
                                _buildDetailRow(
                                  'Registrar',
                                  _ipo?.registrar ?? 'N/A',
                                ),
                                if (appliedPanNames.isNotEmpty)
                                  _buildDetailRow(
                                    'Tracked PANs',
                                    appliedPanNames,
                                  ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 20),

                        // Allotment History Log Card
                        Card(
                          elevation: 0,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                            side: const BorderSide(color: AppColors.border),
                          ),
                          color: Colors.white,
                          child: Padding(
                            padding: const EdgeInsets.all(18),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  mainAxisAlignment:
                                      MainAxisAlignment.spaceBetween,
                                  children: [
                                    const Text(
                                      'Allotment Check History',
                                      style: TextStyle(
                                        fontSize: 15,
                                        fontWeight: FontWeight.bold,
                                        color: AppColors.textPrimary,
                                      ),
                                    ),
                                    IconButton(
                                      icon: const Icon(Icons.refresh, size: 18),
                                      onPressed: () {
                                        final refreshState =
                                            ref.read(refreshJobProvider);
                                        if (refreshState.isRefreshing) {
                                          _loadDetails(silent: true);
                                        } else {
                                          ref
                                              .read(refreshJobProvider.notifier)
                                              .triggerManualRefresh();
                                        }
                                      },
                                    ),
                                  ],
                                ),
                                const Divider(height: 16),
                                if (_history.isEmpty)
                                  const Padding(
                                    padding: EdgeInsets.symmetric(vertical: 12),
                                    child: Text(
                                      'No previous check logs for this IPO.',
                                      style: TextStyle(
                                        fontSize: 13,
                                        color: AppColors.textSecondary,
                                      ),
                                    ),
                                  )
                                else
                                  ListView.separated(
                                    shrinkWrap: true,
                                    physics:
                                        const NeverScrollableScrollPhysics(),
                                    itemCount: _history.length,
                                    separatorBuilder: (_, _) =>
                                        const Divider(height: 16),
                                    itemBuilder: (context, idx) {
                                      final item = _history[idx];
                                      final diag = item.diagnosticMessage != null
                                          ? ' • ${item.diagnosticMessage}'
                                          : '';
                                      final panTag = item.panDisplayName;
                                      return Row(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Container(
                                            margin: const EdgeInsets.only(
                                              top: 4,
                                            ),
                                            width: 8,
                                            height: 8,
                                            decoration: BoxDecoration(
                                              shape: BoxShape.circle,
                                              color: item.status ==
                                                      AllotmentStatusEnum
                                                          .allotted
                                                  ? AppColors.success
                                                  : item.status ==
                                                          AllotmentStatusEnum
                                                              .notAllotted
                                                      ? AppColors.neutral
                                                      : AppColors.error,
                                            ),
                                          ),
                                          const SizedBox(width: 12),
                                          Expanded(
                                            child: Column(
                                              crossAxisAlignment:
                                                  CrossAxisAlignment.start,
                                              children: [
                                                Row(
                                                  mainAxisAlignment:
                                                      MainAxisAlignment
                                                          .spaceBetween,
                                                  children: [
                                                    Flexible(
                                                      child: Text(
                                                        '${allotmentStatusLabel(item.status)}${panTag != null ? ' • $panTag' : ''}',
                                                        style: const TextStyle(
                                                          fontWeight:
                                                              FontWeight.bold,
                                                          fontSize: 13,
                                                        ),
                                                      ),
                                                    ),
                                                    const SizedBox(width: 8),
                                                    Text(
                                                      DateFormat(
                                                        'dd MMM, hh:mm a',
                                                      ).format(
                                                        item.timestamp
                                                            .toLocal(),
                                                      ),
                                                      style: const TextStyle(
                                                        fontSize: 11,
                                                        color: AppColors
                                                            .textSecondary,
                                                      ),
                                                    ),
                                                  ],
                                                ),
                                                const SizedBox(height: 2),
                                                Text(
                                                  'Source: ${item.source}$diag',
                                                  style: const TextStyle(
                                                    fontSize: 12,
                                                    color:
                                                        AppColors.textSecondary,
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ),
                                        ],
                                      );
                                    },
                                  ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 30),
                      ],
                    ),
                  ),
      ),
    );
  }
}
