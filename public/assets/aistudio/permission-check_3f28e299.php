<?php
$p = __DIR__ . '/storage/permission-test.tmp';

var_dump(file_put_contents($p, 'test') !== false);
var_dump(chmod($p, 0600));

clearstatcache(true, $p);

printf("Actual mode: %o\n", fileperms($p) & 0777);
printf("Expected mode: 600\n");

unlink($p);
