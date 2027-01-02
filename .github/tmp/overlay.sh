set -eu
# overlay.sh REPO IN.tar.xz OUT.tar.xz : the released build with this branch's settings and prompt
repo=$(realpath "$1"); in=$(realpath "$2"); out=$(realpath -m "$3"); t=$(mktemp -d)
tar xf "$in" -C "$t"; cp "$repo/settings/librewolf.cfg" "$t/mcbrowser/"; cp "$repo/settings/distribution/policies.json" "$t/mcbrowser/distribution/"
mkdir "$t/o"; (cd "$t/o"; unzip -q ../mcbrowser/omni.ja || [ $? -le 2 ]
f=moz-src/browser/modules/EMEPermissionPrompt.sys.mjs; grep -q remember2 $f
sed -i 's|^      options.checkbox.label =|      options.checkbox.checked = true;\n&|' $f; grep -q 'checked = true' $f
find . -type f | sed 's|^\./||' > ../list; rm ../mcbrowser/omni.ja; zip -q -0 -X ../mcbrowser/omni.ja -@ < ../list)
tar cJf "$out" -C "$t" mcbrowser
