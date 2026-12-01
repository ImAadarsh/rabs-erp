import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api_client.dart';
import '../../core/meta_provider.dart';
import '../../core/theme.dart';
import '../../shared/forms.dart';
import '../../shared/responsive.dart';
import '../../shared/widgets.dart';

class JobsListPage extends ConsumerStatefulWidget {
  const JobsListPage({super.key});

  @override
  ConsumerState<JobsListPage> createState() => _JobsListPageState();
}

class _JobsListPageState extends ConsumerState<JobsListPage> {
  static const int _pageSize = 25;

  List<dynamic> _jobs = [];
  int _total = 0;
  int _page = 1;
  String _status = '';
  String _staffId = '';
  String _sort = 'recent';
  bool _openOnly = true;
  String? _error;
  bool _loading = true;
  final _filter = TextEditingController();
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _filter.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final q = _filter.text.trim();
      final r = await ref.read(dioProvider).rabsGet('/jobs', query: {
            'page': _page,
            'limit': _pageSize,
            'sort': _sort,
            if (_status.isNotEmpty) 'status': _status,
            if (_staffId.isNotEmpty) 'staff': _staffId,
            if (_status.isEmpty && _openOnly) 'open': '1',
            if (q.isNotEmpty) 'q': q,
          }) as Map;
      setState(() {
        _jobs = (r['data'] as List?) ?? (r['jobs'] as List?) ?? [];
        _total = (r['total'] as num?)?.toInt() ?? _jobs.length;
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _error = apiErrorMessage(e);
        _loading = false;
      });
    }
  }

  int get _activeFilterCount {
    var n = 0;
    if (_status.isNotEmpty) n++;
    if (_staffId.isNotEmpty) n++;
    if (!_openOnly && _status.isEmpty) n++;
    if (_sort != 'recent') n++;
    return n;
  }

  Future<void> _openFiltersSheet(List<Map> statuses, List<Map<String, dynamic>> staff) async {
    var statusV = _status;
    var staffV = _staffId;
    var sortV = _sort;
    var openV = _openOnly;
    final applied = await showRabsSheet<bool>(
      context,
      title: 'Filter jobs',
      subtitle: 'Narrow down jobs by status, staff, or sort order',
      builder: (ctx, setLocal) => FormStack(
        topPad: 8,
        children: [
          if (statuses.isNotEmpty)
            RabsDropdown<String>(
              label: 'Job status',
              value: statusV,
              items: [
                const DropdownMenuItem(value: '', child: Text('All statuses')),
                for (final s in statuses)
                  DropdownMenuItem(value: '${s['code']}', child: Text(nz(s['label'] ?? s['name'], '${s['code']}'))),
              ],
              onChanged: (v) => setLocal(() => statusV = v ?? ''),
            ),
          if (staff.isNotEmpty)
            RabsDropdown<String>(
              label: 'Assigned staff',
              value: staffV,
              items: [
                const DropdownMenuItem(value: '', child: Text('All staff')),
                for (final s in staff)
                  DropdownMenuItem(value: '${s['id']}', child: Text(nz(s['name'] ?? s['email'], 'Staff'), overflow: TextOverflow.ellipsis)),
              ],
              onChanged: (v) => setLocal(() => staffV = v ?? ''),
            ),
          RabsDropdown<String>(
            label: 'Sort by',
            value: sortV,
            items: const [
              DropdownMenuItem(value: 'recent', child: Text('Recently updated')),
              DropdownMenuItem(value: 'oldest', child: Text('Oldest first')),
              DropdownMenuItem(value: 'balance', child: Text('Highest balance')),
            ],
            onChanged: (v) => setLocal(() => sortV = v ?? 'recent'),
          ),
          if (statusV.isEmpty)
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Open jobs only', style: TextStyle(fontWeight: FontWeight.w700)),
              subtitle: const Text('Hide closed jobs from the list'),
              value: openV,
              onChanged: (v) => setLocal(() => openV = v),
            ),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: () {
                    setLocal(() {
                      statusV = '';
                      staffV = '';
                      sortV = 'recent';
                      openV = true;
                    });
                  },
                  child: const Text('Reset'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                flex: 2,
                child: FilledButton(
                  onPressed: () => Navigator.pop(ctx, true),
                  child: const Text('Apply filters'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
    if (applied == true) {
      setState(() {
        _status = statusV;
        _staffId = staffV;
        _sort = sortV;
        _openOnly = openV;
        _page = 1;
      });
      _load();
    }
  }

  void _onSearchChanged(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      _page = 1;
      _load();
    });
  }

  Widget _tile(Map j) => Card(
        margin: const EdgeInsets.only(bottom: 8),
        child: ListTile(
          minVerticalPadding: 12,
          title: Text(joinClean([j['jobNumber'], j['customerName']]), style: const TextStyle(fontWeight: FontWeight.w800)),
          subtitle: Padding(padding: const EdgeInsets.only(top: 2), child: Text(nz(j['address'] ?? j['siteAddress'], ''))),
          trailing: Row(mainAxisSize: MainAxisSize.min, children: [StatusChip.fromJob(j), const SizedBox(width: 2), const Icon(Icons.chevron_right, color: RabsTheme.brand)]),
          onTap: () => context.push('/staff/jobs/${j['id']}'),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final meta = ref.watch(rabsMetaProvider).valueOrNull;
    final statuses = ((meta?['statuses'] as List?) ?? []).whereType<Map>().where((s) => s['isActive'] != false).toList();
    final staff = metaStaff(meta);
    final totalPages = (_total / _pageSize).ceil().clamp(1, 999999);
    final filterCount = _activeFilterCount;

    return SafeArea(
      child: RefreshIndicator(
        onRefresh: _load,
        child: PageBody(
          maxWidth: 1100,
          children: [
            Row(
              children: [
                const Expanded(child: BrandHeader(subtitle: 'Search, filter and paginate through all jobs')),
                if (!_loading)
                  Text(
                    '$_total found',
                    style: TextStyle(color: Colors.grey.shade700, fontWeight: FontWeight.w700, fontSize: 13),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            if (statuses.isNotEmpty) ...[
              SizedBox(
                height: 40,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: const Text('All'),
                        selected: _status.isEmpty,
                        onSelected: (_) {
                          setState(() {
                            _status = '';
                            _page = 1;
                          });
                          _load();
                        },
                      ),
                    ),
                    for (final s in statuses)
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: ChoiceChip(
                          label: Text(nz(s['label'] ?? s['name'], '${s['code']}')),
                          selected: _status == '${s['code']}',
                          onSelected: (_) {
                            setState(() {
                              _status = _status == '${s['code']}' ? '' : '${s['code']}';
                              _page = 1;
                            });
                            _load();
                          },
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
            ],
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _filter,
                    decoration: InputDecoration(
                      hintText: 'Search customer, phone, postcode, job / quote no…',
                      prefixIcon: const Icon(Icons.search, color: RabsTheme.brandDark),
                      suffixIcon: _filter.text.isEmpty
                          ? null
                          : IconButton(
                              icon: const Icon(Icons.clear),
                              onPressed: () {
                                _filter.clear();
                                setState(() => _page = 1);
                                _load();
                              },
                            ),
                    ),
                    onChanged: (v) {
                      setState(() {});
                      _onSearchChanged(v);
                    },
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton.tonalIcon(
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(0, 52),
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                  ),
                  onPressed: () => _openFiltersSheet(statuses, staff),
                  icon: const Icon(Icons.tune, size: 18),
                  label: Text(filterCount > 0 ? 'Filters ($filterCount)' : 'Filters'),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                DropdownButtonHideUnderline(
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    decoration: BoxDecoration(
                      border: Border.all(color: Colors.grey.shade300),
                      borderRadius: BorderRadius.circular(12),
                      color: Colors.white,
                    ),
                    child: DropdownButton<String>(
                      value: _sort,
                      isDense: true,
                      items: const [
                        DropdownMenuItem(value: 'recent', child: Text('Recently updated')),
                        DropdownMenuItem(value: 'oldest', child: Text('Oldest first')),
                        DropdownMenuItem(value: 'balance', child: Text('Highest balance')),
                      ],
                      onChanged: (v) {
                        if (v == null) return;
                        setState(() {
                          _sort = v;
                          _page = 1;
                        });
                        _load();
                      },
                    ),
                  ),
                ),
                if (_status.isEmpty)
                  FilterChip(
                    label: Text(_openOnly ? 'Open only' : 'Incl. closed'),
                    selected: _openOnly,
                    onSelected: (v) {
                      setState(() {
                        _openOnly = v;
                        _page = 1;
                      });
                      _load();
                    },
                  ),
              ],
            ),
            const SizedBox(height: 12),
            if (_error != null) ErrorBanner(_error!, onRetry: _load),
            if (_loading) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
            if (!_loading && _jobs.isEmpty && _status.isEmpty && _filter.text.trim().isEmpty)
              const EmptyState(
                'No jobs yet',
                hint: 'Tap + to start the first customer enquiry.',
                icon: Icons.work_outline,
              ),
            if (!_loading && _jobs.isEmpty && (_status.isNotEmpty || _filter.text.trim().isNotEmpty))
              const EmptyState('No jobs match that filter', hint: 'Clear the search or status filter to see everything again.'),
            if (!_loading && _jobs.isNotEmpty) ...[
              TwoColumn(
                left: [for (var i = 0; i < _jobs.length; i += 2) _tile(_jobs[i] as Map)],
                right: [for (var i = 1; i < _jobs.length; i += 2) _tile(_jobs[i] as Map)],
              ),
              if (totalPages > 1) ...[
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    OutlinedButton.icon(
                      onPressed: _page <= 1
                          ? null
                          : () {
                              setState(() => _page--);
                              _load();
                            },
                      icon: const Icon(Icons.chevron_left),
                      label: const Text('Previous'),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      child: Text('Page $_page of $totalPages', style: const TextStyle(fontWeight: FontWeight.w700)),
                    ),
                    OutlinedButton.icon(
                      onPressed: _page >= totalPages
                          ? null
                          : () {
                              setState(() => _page++);
                              _load();
                            },
                      icon: const Icon(Icons.chevron_right),
                      label: const Text('Next'),
                    ),
                  ],
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }
}
