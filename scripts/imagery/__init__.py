import os
for _v in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS'):   # the work is split into processes; threads inside them only fight
    os.environ.setdefault(_v, '1')
