import 'package:flutter/material.dart';
import '../core/constants/app_colors.dart';

class DashboardSkeletonList extends StatefulWidget {
  const DashboardSkeletonList({super.key});

  @override
  State<DashboardSkeletonList> createState() => _DashboardSkeletonListState();
}

class _DashboardSkeletonListState extends State<DashboardSkeletonList>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1100),
    )..repeat(reverse: true);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, _) {
        final alpha = 0.45 + (_controller.value * 0.4);
        final boneColor = Color.lerp(
          palette.skeletonBase,
          palette.skeletonHighlight,
          alpha,
        )!;
        return Column(
          children: List.generate(
            3,
            (index) => Padding(
              padding: EdgeInsets.only(bottom: index == 2 ? 0 : 8),
              child: _SkeletonCard(color: boneColor),
            ),
          ),
        );
      },
    );
  }
}

class _SkeletonCard extends StatelessWidget {
  final Color color;

  const _SkeletonCard({required this.color});

  Widget _bone(double width, double height, {double radius = 3}) {
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(radius),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Container(
      decoration: BoxDecoration(
        color: palette.surface,
        border: Border(
          top: BorderSide(color: palette.border),
          bottom: BorderSide(color: palette.border),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 9),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    _bone(34, 34, radius: 4),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: _bone(165, 14),
                      ),
                    ),
                    const SizedBox(width: 8),
                    _bone(88, 22, radius: 20),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    _bone(46, 16, radius: 3),
                    const SizedBox(width: 6),
                    _bone(110, 11),
                  ],
                ),
              ],
            ),
          ),
          Divider(height: 1, color: palette.borderSubtle),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _bone(50, 9),
                      const SizedBox(height: 5),
                      _bone(72, 12),
                    ],
                  ),
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.center,
                    children: [
                      _bone(54, 9),
                      const SizedBox(height: 5),
                      _bone(76, 12),
                    ],
                  ),
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      _bone(46, 9),
                      const SizedBox(height: 5),
                      _bone(78, 12),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
