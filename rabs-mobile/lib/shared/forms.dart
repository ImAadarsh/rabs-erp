import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/theme.dart';

/// Vertical stack for form fields. Adds breathing room above the first field (floating
/// labels sit half-above their border and get clipped/overlapped inside scroll views,
/// dialogs and sheets without it) and a consistent gap between fields.
class FormStack extends StatelessWidget {
  const FormStack({super.key, required this.children, this.gap = 16, this.topPad = 10, this.mainAxisSize = MainAxisSize.min});
  final List<Widget> children;
  final double gap;
  final double topPad;
  final MainAxisSize mainAxisSize;

  @override
  Widget build(BuildContext context) {
    final out = <Widget>[];
    for (var i = 0; i < children.length; i++) {
      if (i > 0) out.add(SizedBox(height: gap));
      out.add(children[i]);
    }
    return Padding(
      padding: EdgeInsets.only(top: topPad),
      child: Column(
        mainAxisSize: mainAxisSize,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: out,
      ),
    );
  }
}

/// Two fields side by side, each with its own width (never overlapping, wraps on very narrow screens).
class FieldRow extends StatelessWidget {
  const FieldRow({super.key, required this.children, this.gap = 12});
  final List<Widget> children;
  final double gap;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, c) {
      if (c.maxWidth < 280 && children.length > 1) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (var i = 0; i < children.length; i++) ...[
              if (i > 0) SizedBox(height: gap + 4),
              children[i],
            ],
          ],
        );
      }
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) SizedBox(width: gap),
            Expanded(child: children[i]),
          ],
        ],
      );
    });
  }
}

/// A modal dialog whose content is scrollable, width-capped and padded so labels never clip.
Future<T?> showRabsDialog<T>(
  BuildContext context, {
  required String title,
  String? subtitle,
  required WidgetBuilder builder,
  required List<Widget> Function(BuildContext ctx) actions,
  double maxWidth = 480,
}) {
  return showDialog<T>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title, style: const TextStyle(fontWeight: FontWeight.w800)),
      scrollable: true,
      insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
      contentPadding: const EdgeInsets.fromLTRB(24, 8, 24, 8),
      content: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth, minWidth: 0),
        child: SizedBox(
          width: maxWidth,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (subtitle != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Text(subtitle, style: TextStyle(color: Colors.grey.shade700, height: 1.35, fontSize: 13.5)),
                ),
              builder(ctx),
            ],
          ),
        ),
      ),
      actionsPadding: const EdgeInsets.fromLTRB(16, 4, 16, 14),
      actions: actions(ctx),
    ),
  );
}

/// Keyboard-aware bottom sheet for forms. Wrapped in Material so ink/labels render correctly
/// on web, scrolls when the keyboard is up, and is width-capped on tablets/desktop.
Future<T?> showRabsSheet<T>(
  BuildContext context, {
  required String title,
  String? subtitle,
  required Widget Function(BuildContext ctx, StateSetter setLocal) builder,
  double maxWidth = 640,
  bool fullHeight = false,
}) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    constraints: BoxConstraints(maxWidth: maxWidth),
    backgroundColor: Colors.white,
    builder: (ctx) {
      return StatefulBuilder(
        builder: (ctx, setLocal) {
          final media = MediaQuery.of(ctx);
          return Material(
            color: Colors.white,
            child: AnimatedPadding(
              duration: const Duration(milliseconds: 120),
              padding: EdgeInsets.only(bottom: media.viewInsets.bottom),
              child: ConstrainedBox(
                constraints: BoxConstraints(maxHeight: fullHeight ? media.size.height * 0.9 : media.size.height * 0.88),
                child: Column(
                  mainAxisSize: fullHeight ? MainAxisSize.max : MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(20, 0, 20, 0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(title, style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 19, color: RabsTheme.ink)),
                          if (subtitle != null) ...[
                            const SizedBox(height: 4),
                            Text(subtitle, style: TextStyle(color: Colors.grey.shade700, height: 1.35, fontSize: 13.5)),
                          ],
                        ],
                      ),
                    ),
                    Flexible(
                      fit: fullHeight ? FlexFit.tight : FlexFit.loose,
                      child: SingleChildScrollView(
                        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                        padding: const EdgeInsets.fromLTRB(20, 6, 20, 24),
                        child: builder(ctx, setLocal),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      );
    },
  );
}

/// Dropdown that never overflows on long labels and matches text fields.
class RabsDropdown<T> extends StatelessWidget {
  const RabsDropdown({
    super.key,
    required this.label,
    required this.value,
    required this.items,
    required this.onChanged,
    this.helper,
  });
  final String label;
  final T? value;
  final List<DropdownMenuItem<T>> items;
  final ValueChanged<T?> onChanged;
  final String? helper;

  @override
  Widget build(BuildContext context) {
    return DropdownButtonFormField<T>(
      key: ValueKey('dd-$label-$value'),
      initialValue: items.any((i) => i.value == value) ? value : null,
      isExpanded: true,
      decoration: InputDecoration(labelText: label, helperText: helper),
      items: items,
      onChanged: onChanged,
    );
  }
}

/// A tappable field (date / time / pick) that looks like a text field with a floating label.
class PickerField extends StatelessWidget {
  const PickerField({super.key, required this.label, required this.value, required this.onTap, this.icon = Icons.edit_calendar_outlined, this.placeholder = 'Tap to choose'});
  final String label;
  final String? value;
  final VoidCallback? onTap;
  final IconData icon;
  final String placeholder;

  @override
  Widget build(BuildContext context) {
    final has = value != null && value!.trim().isNotEmpty;
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: InputDecorator(
        decoration: InputDecoration(labelText: label, suffixIcon: Icon(icon, color: RabsTheme.brandDark)),
        child: Text(
          has ? value! : placeholder,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(fontSize: 16, color: has ? RabsTheme.ink : Colors.grey.shade500, fontWeight: has ? FontWeight.w600 : FontWeight.w400),
        ),
      ),
    );
  }
}

/// Decimal text field with safe input filtering.
class NumField extends StatelessWidget {
  const NumField({
    super.key,
    required this.controller,
    required this.label,
    this.prefix,
    this.suffix,
    this.helper,
    this.onChanged,
    this.integer = false,
    this.enabled = true,
  });
  final TextEditingController controller;
  final String label;
  final String? prefix;
  final String? suffix;
  final String? helper;
  final ValueChanged<String>? onChanged;
  final bool integer;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: controller,
      enabled: enabled,
      onChanged: onChanged,
      keyboardType: TextInputType.numberWithOptions(decimal: !integer),
      inputFormatters: [FilteringTextInputFormatter.allow(integer ? RegExp(r'[0-9]') : RegExp(r'[0-9.]'))],
      decoration: InputDecoration(labelText: label, prefixText: prefix, suffixText: suffix, helperText: helper),
    );
  }
}

/// − [qty] + stepper (44px touch targets).
class QtyStepper extends StatelessWidget {
  const QtyStepper({super.key, required this.value, required this.onChanged, this.min = 0, this.max = 10000, this.step = 1, this.compact = false});
  final double value;
  final ValueChanged<double> onChanged;
  final double min;
  final double max;
  final double step;
  final bool compact;

  String get _label => value == value.roundToDouble() ? value.toStringAsFixed(0) : value.toStringAsFixed(2);

  @override
  Widget build(BuildContext context) {
    final size = compact ? 36.0 : 44.0;
    Widget btn(IconData icon, VoidCallback? onTap, String tip) => SizedBox(
          width: size,
          height: size,
          child: IconButton.filledTonal(
            tooltip: tip,
            visualDensity: VisualDensity.compact,
            style: IconButton.styleFrom(
              backgroundColor: RabsTheme.brand.withValues(alpha: 0.1),
              foregroundColor: RabsTheme.brandDark,
              minimumSize: Size(size, size),
              padding: EdgeInsets.zero,
            ),
            onPressed: onTap,
            icon: Icon(icon, size: 20),
          ),
        );
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        btn(Icons.remove, value - step < min ? null : () => onChanged((value - step).clamp(min, max).toDouble()), 'Less'),
        SizedBox(
          width: compact ? 40 : 52,
          child: Text(_label, textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
        ),
        btn(Icons.add, value + step > max ? null : () => onChanged((value + step).clamp(min, max).toDouble()), 'More'),
      ],
    );
  }
}
