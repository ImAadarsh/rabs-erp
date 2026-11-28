import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../core/theme.dart';
import '../core/uploads.dart';
import 'forms.dart';

/// Asks camera vs gallery (phones) and returns the picked, compressed photos.
/// On web the browser file chooser is used for both.
Future<List<XFile>> pickPhotosWithSheet(BuildContext context, {int limit = 12}) async {
  final source = await showRabsSheet<String>(
    context,
    title: 'Add photos',
    subtitle: 'Photos are shrunk automatically so they upload quickly.',
    maxWidth: 480,
    builder: (ctx, _) => FormStack(
      topPad: 6,
      gap: 10,
      children: [
        FilledButton.icon(
          onPressed: () => Navigator.pop(ctx, 'camera'),
          icon: const Icon(Icons.photo_camera_outlined),
          label: const Text('Take a photo'),
        ),
        OutlinedButton.icon(
          onPressed: () => Navigator.pop(ctx, 'gallery'),
          icon: const Icon(Icons.photo_library_outlined),
          label: const Text('Choose from gallery'),
        ),
      ],
    ),
  );
  if (source == null) return [];
  try {
    return await pickPhotos(camera: source == 'camera', limit: limit);
  } catch (_) {
    return [];
  }
}

/// Inline progress bar for an upload in flight.
class UploadProgress extends StatelessWidget {
  const UploadProgress({super.key, required this.done, required this.total, required this.fraction});
  final int done;
  final int total;
  final double fraction;

  @override
  Widget build(BuildContext context) {
    final overall = total == 0 ? 0.0 : ((done + fraction.clamp(0, 1)) / total).clamp(0.0, 1.0);
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: RabsTheme.gold.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(12)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Uploading photo ${(done + 1).clamp(1, total)} of $total…', style: const TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          LinearProgressIndicator(value: overall <= 0 ? null : overall, minHeight: 6, borderRadius: BorderRadius.circular(6)),
        ],
      ),
    );
  }
}
