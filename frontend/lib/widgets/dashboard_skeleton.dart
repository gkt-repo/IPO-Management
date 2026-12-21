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
              padding: EdgeInsets.only(bottom: index == 2 ? 0 : 12),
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

  Widget _bone(double width, double height, {double radius = 6}) {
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
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: palette.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: palette.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              _bone(42, 42, radius: 12),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _bone(180, 14),
                    const SizedBox(height: 8),
                    _bone(100, 11),
                  ],
                ),
              ),
              _bone(62, 20, radius: 6),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              _bone(56, 22, radius: 20),
              const SizedBox(width: 10),
              _bone(140, 12),
            ],
          ),
          const SizedBox(height: 12),
          Container(
            height: 48,
            decoration: BoxDecoration(
              color: palette.surfaceSubtle,
              borderRadius: BorderRadius.circular(10),
            ),
          ),
        ],
      ),
    );
  }
}
