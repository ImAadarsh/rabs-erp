import 'package:flutter/material.dart';

/// Layout breakpoints used across the app.
class Breakpoints {
  static const tablet = 720.0;
  static const desktop = 1100.0;
  static bool isWide(BuildContext c) => MediaQuery.sizeOf(c).width >= tablet;
  static bool isDesktop(BuildContext c) => MediaQuery.sizeOf(c).width >= desktop;
}

/// Centres content and caps its width so pages don't stretch across a desktop monitor.
class MaxWidth extends StatelessWidget {
  const MaxWidth({super.key, required this.child, this.width = 1080});
  final Widget child;
  final double width;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.topCenter,
      child: ConstrainedBox(constraints: BoxConstraints(maxWidth: width), child: child),
    );
  }
}

/// Two columns on wide screens, a single stacked column on phones.
class TwoColumn extends StatelessWidget {
  const TwoColumn({super.key, required this.left, required this.right, this.gap = 16, this.leftFlex = 1, this.rightFlex = 1, this.breakpoint = Breakpoints.tablet});
  final List<Widget> left;
  final List<Widget> right;
  final double gap;
  final int leftFlex;
  final int rightFlex;
  final double breakpoint;

  @override
  Widget build(BuildContext context) {
    Widget col(List<Widget> items) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (var i = 0; i < items.length; i++) ...[
              if (i > 0) SizedBox(height: gap),
              items[i],
            ],
          ],
        );
    return LayoutBuilder(builder: (context, c) {
      if (c.maxWidth < breakpoint) {
        return col([...left, ...right]);
      }
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(flex: leftFlex, child: col(left)),
          SizedBox(width: gap),
          Expanded(flex: rightFlex, child: col(right)),
        ],
      );
    });
  }
}

/// Scrollable page body: pull-to-refresh, centred max width, consistent padding.
class PageBody extends StatelessWidget {
  const PageBody({super.key, required this.children, this.onRefresh, this.maxWidth = 1080, this.padding});
  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  final double maxWidth;
  final EdgeInsets? padding;

  @override
  Widget build(BuildContext context) {
    final w = MediaQuery.sizeOf(context).width;
    final h = w >= Breakpoints.tablet ? 28.0 : 16.0;
    final list = ListView(
      padding: padding ?? EdgeInsets.fromLTRB(h, 14, h, 100),
      children: [
        Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: maxWidth),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
          ),
        ),
      ],
    );
    if (onRefresh == null) return list;
    return RefreshIndicator(onRefresh: onRefresh!, child: list);
  }
}
