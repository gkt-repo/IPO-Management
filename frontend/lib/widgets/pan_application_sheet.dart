import 'package:flutter/material.dart';
import '../core/constants/app_colors.dart';
import '../core/models/ipo_model.dart';
import '../core/models/pan_model.dart';
import '../core/utils/formatters.dart';

Future<void> showPanApplicationSheet({
  required BuildContext context,
  required IpoItemModel rawIpo,
  required List<SavedPanModel> pans,
  required Future<bool> Function(List<String> selectedIds) onSave,
  required VoidCallback onSaveError,
}) {
  final validPanIds = pans.map((p) => p.id).toSet();
  final selectedIds = <String>{
    for (final check in rawIpo.panChecks)
      if (check.hasApplied && validPanIds.contains(check.panId)) check.panId,
  };
  final lockedIds = <String>{
    for (final check in rawIpo.panChecks)
      if (check.status == AllotmentStatusEnum.allotted &&
          validPanIds.contains(check.panId))
        check.panId,
  };
  final allLocked = lockedIds.length == pans.length;
  bool isSaving = false;

  final outerPalette = context.palette;
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: outerPalette.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) {
      return StatefulBuilder(
        builder: (context, setSheetState) {
          final palette = context.palette;
          return SafeArea(
            top: false,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Drag handle
                const SizedBox(height: 10),
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(
                      color: palette.borderStrong,
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 14, 12, 8),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Applied PANs • ${rawIpo.name}',
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                                color: palette.textPrimary,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            const SizedBox(height: 3),
                            Text(
                              'Select the PAN cards used to apply for this IPO.',
                              style: TextStyle(
                                fontSize: 12,
                                color: palette.textSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                      TextButton(
                        onPressed: (isSaving || allLocked)
                            ? null
                            : () {
                                setSheetState(() {
                                  if (selectedIds.length == pans.length) {
                                    selectedIds
                                      ..clear()
                                      ..addAll(lockedIds);
                                  } else {
                                    selectedIds.addAll(pans.map((p) => p.id));
                                  }
                                });
                              },
                        child: Text(
                          selectedIds.length == pans.length
                              ? 'Clear'
                              : 'Select All',
                        ),
                      ),
                    ],
                  ),
                ),
                const Divider(height: 1),
                Flexible(
                  child: ListView.separated(
                    shrinkWrap: true,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 12,
                    ),
                    itemCount: pans.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 8),
                    itemBuilder: (context, idx) {
                      final pan = pans[idx];
                      final check = rawIpo.checkForPan(pan.id);
                      final isLocked = lockedIds.contains(pan.id);
                      final isChecked = selectedIds.contains(pan.id);
                      final subtitleText = isLocked
                          ? 'Confirmed allotted (${check?.allottedQuantity ?? 0} shares)'
                          : (check != null && check.hasApplied
                                ? 'Status: ${allotmentStatusLabel(check.status)}'
                                : pan.panMasked);

                      return Material(
                        color: isLocked
                            ? palette.successLight.withValues(alpha: 0.65)
                            : isChecked
                            ? palette.primaryFg.withValues(alpha: 0.08)
                            : palette.surfaceSubtle,
                        clipBehavior: Clip.antiAlias,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                          side: BorderSide(
                            color: isLocked
                                ? palette.success.withValues(alpha: 0.35)
                                : isChecked
                                ? palette.primaryFg.withValues(alpha: 0.4)
                                : palette.border,
                          ),
                        ),
                        child: CheckboxListTile(
                          value: isChecked,
                          activeColor: palette.primaryButtonBg,
                          controlAffinity: ListTileControlAffinity.leading,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                          ),
                          secondary: isLocked
                              ? Tooltip(
                                  message: 'Allotted PANs cannot be unmarked',
                                  child: Icon(
                                    Icons.lock_rounded,
                                    size: 16,
                                    color: palette.success,
                                  ),
                                )
                              : null,
                          title: Text(
                            pan.displayName,
                            style: TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: 14,
                              color: palette.textPrimary,
                            ),
                          ),
                          subtitle: Text(
                            subtitleText,
                            style: TextStyle(
                              fontSize: 12,
                              color: isLocked
                                  ? palette.success
                                  : palette.textSecondary,
                              fontWeight: isLocked
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                              fontFeatures: tabularFigures,
                            ),
                          ),
                          onChanged: (isLocked || isSaving)
                              ? null
                              : (val) {
                                  setSheetState(() {
                                    if (val == true) {
                                      selectedIds.add(pan.id);
                                    } else {
                                      selectedIds.remove(pan.id);
                                    }
                                  });
                                },
                        ),
                      );
                    },
                  ),
                ),
                Container(
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
                  decoration: BoxDecoration(
                    color: palette.surface,
                    border: Border(
                      top: BorderSide(color: palette.borderSubtle),
                    ),
                  ),
                  child: ElevatedButton(
                    onPressed: isSaving
                        ? null
                        : () async {
                            setSheetState(() => isSaving = true);
                            final ok = await onSave(selectedIds.toList());
                            if (ctx.mounted) {
                              Navigator.of(ctx).pop();
                            }
                            if (!ok) {
                              onSaveError();
                            }
                          },
                    child: isSaving
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : Text(
                            'Save (${selectedIds.length} PAN${selectedIds.length == 1 ? '' : 's'})',
                          ),
                  ),
                ),
              ],
            ),
          );
        },
      );
    },
  );
}
